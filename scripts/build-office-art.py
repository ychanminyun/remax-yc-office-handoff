#!/usr/bin/env python3
"""
아트 키트(../AI-Agent-Office_Art-Kit_v001) → 앱 런타임 파일(public/office-art/)

- 에이전트 36종: 외형마다 시트 1장 (56×60 프레임, 4열 × 6행)
    행 0 idle-front · 1 walk-south · 2 walk-north · 3 walk-west · 4 walk-east · 5 work-seated-south
    각 행은 manifest의 order([1,2,3,2])대로 프레임을 미리 펼쳐 둠 → CSS steps(4)로 그대로 재생
- 가구·장비·소품: sprite-library에 등록된 개별 PNG 중 화면에서 쓰는 것만 복사
- 바닥 재질: empty 맵의 각 방 안쪽을 잘라 저장 (방 바닥은 cover로, 복도는 반복)
- manifest.json: 프레임 크기·발 기준점·재생 속도·가구 크기·재질 목록

다시 만들기:  python3 scripts/build-office-art.py
"""
import json
import os
import shutil
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
KIT = os.path.abspath(os.path.join(APP, "..", "AI-Agent-Office_Art-Kit_v001"))
OUT = os.path.join(APP, "public", "office-art")

if not os.path.isdir(KIT):
    sys.exit(f"아트 키트 폴더가 없어요: {KIT}")

ROWS = ["idle-front", "walk-south", "walk-north", "walk-west", "walk-east", "work-seated-south"]
USED_SPRITES = [
    "desk-oak", "desk-walnut", "desk-corner", "desk-reception", "table-conference", "table-coffee",
    "chair-navy", "chair-tan", "sofa-burgundy", "chair-lounge", "laptop-silver-open", "laptop-dark-open", "laptop-silver-closed",
    "monitor-single", "mug", "plant-floor", "plant-desk", "bookshelf", "cabinet", "coffee-machine",
    "water-cooler", "whiteboard", "server-rack", "printer", "wastebasket", "pinboard", "clock",
    "framed-landscape", "desk-lamp",
]
# empty 맵(1672×941)의 방 안쪽 바닥 (x, y, w, h) — 벽 안쪽만
TILES = {
    "yellow": (40, 50, 440, 240),
    "lavender": (552, 50, 290, 240),
    "cream": (912, 50, 720, 240),
    "pink": (40, 375, 470, 205),
    "purple": (1160, 375, 470, 205),
    "blue": (40, 668, 470, 222),
    "green": (580, 668, 510, 222),
    "orange": (1162, 668, 470, 222),
}
HALL = (630, 360, 240, 240)  # 로비 바닥: 반복 무늬


def rel(*p):
    return os.path.join(KIT, *p)


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, "agents"))
    os.makedirs(os.path.join(OUT, "sprites"))
    os.makedirs(os.path.join(OUT, "tiles"))

    motion = json.load(open(rel("10_agents", "motion-v001", "aof_agent_motion-manifest_v001.json")))
    roster = {a["id"]: a for a in json.load(open(rel("10_agents", "aof_agent_roster_v001.json")))}
    fw, fh = motion["frameSize"]
    agents = []
    for a in motion["agents"]:
        sheet = Image.new("RGBA", (fw * 4, fh * len(ROWS)), (0, 0, 0, 0))
        idle = Image.open(rel(roster[a["id"]]["file"])).convert("RGBA")
        for c in range(4):
            sheet.paste(idle, (c * fw, 0))
        for r, action in enumerate(ROWS[1:], start=1):
            files = a["clips"][action]
            order = motion["actions"][action]["order"]
            for c, n in enumerate(order):
                frame = Image.open(rel("10_agents", motion["pathBase"], files[n - 1])).convert("RGBA")
                sheet.paste(frame, (c * fw, r * fh))
        num = a["id"].split("-")[1]
        sheet.save(os.path.join(OUT, "agents", f"agent-{num}.png"), optimize=True)
        agents.append({"id": a["id"], "outfit": a["outfit"], "sheet": f"agents/agent-{num}.png"})

    lib = json.load(open(rel("09_large-office", "aof_sprite-library_large-map_v001.json")))
    sprites = {}
    for item in lib["items"]:
        if item["name"] in USED_SPRITES:
            shutil.copyfile(rel(item["file"]), os.path.join(OUT, "sprites", f"{item['name']}.png"))
            sprites[item["name"]] = {"file": f"sprites/{item['name']}.png", "w": item["width"], "h": item["height"]}

    empty = Image.open(rel("09_large-office", "aof_map_large-office_empty_v001.png")).convert("RGBA")
    tiles = {}
    for name, (x, y, w, h) in TILES.items():
        empty.crop((x, y, x + w, y + h)).save(os.path.join(OUT, "tiles", f"{name}.png"), optimize=True)
        tiles[name] = {"file": f"tiles/{name}.png", "w": w, "h": h}
    x, y, w, h = HALL
    empty.crop((x, y, x + w, y + h)).save(os.path.join(OUT, "tiles", "hall.png"), optimize=True)
    tiles["hall"] = {"file": "tiles/hall.png", "w": w, "h": h, "repeat": True}

    manifest = {
        "source": "AI-Agent-Office_Art-Kit_v001",
        "frame": {"w": fw, "h": fh, "pivot": motion["pivotPx"]},
        "rows": ROWS,
        "frameMs": {k: v["frameMs"] for k, v in motion["actions"].items()},
        "agents": agents,
        "sprites": sprites,
        "tiles": tiles,
        "mapSize": lib["mapSize"],
    }
    # 재질 평균색 (방 바닥색과 가장 가까운 재질을 고를 때 씀)
    for name, t in tiles.items():
        im = Image.open(os.path.join(OUT, t["file"])).convert("RGB").resize((1, 1), Image.BOX)
        t["avg"] = "#%02x%02x%02x" % im.getpixel((0, 0))
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), ensure_ascii=False, indent=1)
    ts = (
        "// 자동 생성: scripts/build-office-art.py — 직접 고치지 마세요\n"
        f"export const ART_FRAME = {json.dumps(manifest['frame'])} as const;\n"
        f"export const ART_ROWS = {json.dumps(ROWS)} as const;\n"
        f"export const ART_FRAME_MS = {json.dumps(manifest['frameMs'])} as const;\n"
        f"export const ART_AGENT_COUNT = {len(agents)};\n"
        f"export const ART_SPRITES = {json.dumps({k: {'w': v['w'], 'h': v['h']} for k, v in sprites.items()})} as const;\n"
        f"export const ART_TILES = {json.dumps({k: {'avg': v['avg'], 'repeat': bool(v.get('repeat'))} for k, v in tiles.items()})} as const;\n"
    )
    open(os.path.join(APP, "workspace", "office-art.gen.ts"), "w").write(ts)
    size = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs)
    print(f"office-art: 에이전트 {len(agents)} · 가구 {len(sprites)} · 재질 {len(tiles)} · {size / 1024:.0f} KB")


if __name__ == "__main__":
    main()

import { ART_FRAME, ART_ROWS } from "../workspace/office-art.gen";
import { CHARACTER_ART_PATH, characterTraits, isGeneratedLook } from "../workspace/office-character";

type Traits = ReturnType<typeof characterTraits>;
type Pose = { direction: "front" | "back" | "left" | "right"; step: number; seated: boolean };

const INK = "#28212c";
const HAIR_TOP: Record<Traits["hair"], string> = {
  crop: "M15 23V13h3V9h5V7h12v2h5v4h3v10h-5v-7H20v7Z",
  "side-part": "M13 25V14h3v-4h6V7h15v3h5v4h2v11h-5v-9h-6v-4h-3v3h-6v4h-6v6Z",
  waves: "M13 25V15h2v-5h5V7h14v2h6v4h4v14h-5V17h-5v-4h-6v4h-7v5h-3v3Z",
  curls: "M12 25V16h3v-4h4V8h5V5h10v2h5v3h4v4h3v11h-6v-5h-4v-4h-6v2h-6v-2h-5v4h-3v5Z",
  bob: "M12 31V15h3V9h7V6h13v3h7v5h3v17h-7V18h-7v-2H18v15Z",
  long: "M12 38V16h3V9h7V6h13v3h7v5h3v24h-6V20h-5v-4h-7v3h-8v19Z",
  bun: "M14 26V15h3v-5h6V5h3V2h8v3h3v6h5v4h2v11h-5v-8h-7v-5h-4v4h-8v9Z",
  braids: "M13 28V15h3V9h6V6h13v3h6v5h3v14h-6V19h-5v-4h-7v4h-7v9Z",
};
const HAIR_SHINE: Record<Traits["hair"], string> = {
  crop: "M20 12h16v2H20Z", "side-part": "M20 12h10v2h-6v3h-4Zm16 1h5v2h-5Z",
  waves: "M18 13h6v-3h9v2h-7v3h-8Zm17-2h5v3h-5Z",
  curls: "M17 15h4v3h-4Zm6-4h4v3h-4Zm7-2h4v3h-4Zm6 4h4v3h-4Z",
  bob: "M19 12h17v2H19Zm21 7h2v7h-2Z", long: "M17 20h2v15h-2Zm22 0h2v15h-2Z",
  bun: "M25 5h7v2h-7Zm-6 9h8v2h-8Zm16 1h5v2h-5Z",
  braids: "M17 15h3v3h-3Zm4-4h3v3h-3Zm12 0h3v3h-3Zm4 4h3v3h-3Z",
};
const OUTLINE = "M18 31h7v2h6v-2h7v3h3v12h-3v5H18v-5h-3V34h3Z";
const OUTFIT_SHAPES: Record<Traits["outfit"], string> = {
  blazer: "M17 35h7l4 7 4-7h7v14H17Z",
  hoodie: "M16 35h6v-2h12v2h6v14H16Z",
  cardigan: "M16 35h9v4h6v-4h9v14H16Z",
  shirt: "M18 34h20v3h2v11H16V37h2Z",
  dress: "M20 34h16v11h3v7H17v-7h3Z",
  "work-jacket": "M16 35h8v-2h8v2h8v15H16Z",
  vest: "M20 34h5v3h6v-3h5v13h2v2H18v-2h2Z",
  sweater: "M16 36h7v-2h10v2h7v13H16Z",
};

const rect = (fill: string, x: number, y: number, w: number, h: number) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const path = (fill: string, d: string) => `<path fill="${fill}" d="${d}"/>`;

function outfitDetail(outfit: Traits["outfit"], shade: string, light: string) {
  switch (outfit) {
    case "blazer": return path(light, "M23 35h3l2 4 2-4h3l-5 9Z") + rect(shade, 27, 44, 2, 4);
    case "hoodie": return path(shade, "M22 34h12v2h-2v2h-8v-2h-2Z") + rect(light, 25, 38, 1, 4)
      + rect(light, 30, 38, 1, 4) + rect(shade, 23, 44, 10, 3);
    case "cardigan": return rect(light, 26, 36, 4, 13) + rect(shade, 28, 42, 1, 4);
    case "shirt": return path(light, "M22 35h5v3h-2v2h-3Zm7 0h5v5h-3v-2h-2Z") + rect(shade, 27, 38, 2, 10);
    case "dress": return rect(shade, 19, 44, 18, 2) + rect(light, 26, 44, 4, 1);
    case "work-jacket": return rect(light, 19, 39, 5, 3) + rect(light, 32, 39, 5, 3) + rect(shade, 27, 36, 2, 13);
    case "vest": return rect(light, 17, 37, 3, 9) + rect(light, 36, 37, 3, 9) + rect(shade, 27, 38, 2, 10);
    case "sweater": return rect(light, 17, 40, 22, 2) + rect(shade, 17, 46, 22, 2);
  }
}

function drawFrame(traits: Traits, {direction, step, seated}: Pose) {
  const [skinShade, skin, skinLight] = traits.skin;
  const [hairShade, hair, hairLight] = traits.hairColor;
  const [clothShade, cloth, clothLight] = traits.clothes;
  const side = direction === "left" || direction === "right";
  const rear = direction === "back";
  const bob = seated ? 4 : Math.abs(step);
  const reach = seated ? 0 : step * 3;
  const footY = seated ? 53 : 56;
  const leftFootX = side ? 19 + reach : 19;
  const rightFootX = side ? 30 - reach : 30;
  const legColor = traits.outfit === "dress" ? skinShade : "#414256";
  const extraBackHair = traits.hair === "long" || traits.hair === "braids";
  const legs = seated
    ? path(INK, "M17 46h10v3h2v-3h10v10H28v-3h-1v3H17Z")
      + rect(legColor, 19, 48, 7, 6) + rect(legColor, 30, 48, 7, 6)
      + rect("#332735", 17, footY, 9, 3) + rect("#332735", 30, footY, 9, 3)
    : rect(INK, leftFootX - 1, 47, 9, footY - 46)
    + rect(INK, rightFootX - 1, 47, 9, footY - 46)
    + rect(legColor, leftFootX, 48, 6, footY - 48) + rect(legColor, rightFootX, 48, 6, footY - 48)
    + rect("#332735", leftFootX - (side ? 2 : 1), footY, 9, 3)
    + rect("#332735", rightFootX - (side ? 2 : 1), footY, 9, 3);
  const leftArm = (seated ? 17 : 13) + (side ? reach : 0);
  const rightArm = (seated ? 33 : 37) - (side ? reach : 0);
  const armY = seated ? 38 : 39;
  const arms = rect(INK, leftArm - 1, armY - 2, 7, 11) + rect(INK, rightArm - 1, armY - 2, 7, 11)
    + rect(clothShade, leftArm, armY - 1, 5, 7) + rect(cloth, rightArm, armY - 1, 5, 7)
    + rect(skin, leftArm + 1, armY + 6, 4, 3) + rect(skinLight, rightArm, armY + 6, 4, 3);
  const hairRear = extraBackHair ? path(hairShade, "M13 19h7v24h-3v-3h-4Zm23 0h7v21h-4v3h-3Z") : "";
  const faceShape = side ? "M16 14h19v4h4v8h-2v4h-6v3H20v-2h-4Z" : "M14 17h4v-5h20v5h4v10h-3v5h-7v2h-8v-2h-7v-5h-3Z";
  const face = rear ? path(hairShade, faceShape) : path(skinShade, faceShape)
    + path(skin, side ? "M18 17h16v4h3v5h-2v3H22v-2h-4Z" : "M17 19h3v-4h16v4h3v7h-3v4H20v-4h-3Z")
    + rect(skinLight, side ? 22 : 23, 21, 10, 5);
  const eyes = rear ? "" : side
    ? rect(INK, 32, 22, 2, 3) + rect("#fff0da", 34, 22, 1, 2) + rect(skinShade, 34, 28, 3, 1)
    : rect("#fff0da", 20, 22, 4, 3) + rect("#fff0da", 32, 22, 4, 3)
      + rect(INK, 22, 22, 2, 3) + rect(INK, 32, 22, 2, 3) + rect(skinShade, 26, 28, 4, 1);
  const accessory = rear ? "" : traits.accessory === "glasses"
    ? path(INK, side ? "M30 21h7v5h-1v-4h-5v4h-1Z" : "M19 21h8v2h2v-2h8v5h-1v-4h-6v4h-1v-2h-2v2h-1v-4h-6v4h-1Z")
    : traits.accessory === "earrings" ? rect("#e9bc74", side ? 19 : 16, 27, 2, 3) + (side ? "" : rect("#e9bc74", 38, 27, 2, 3)) : "";
  const braids = traits.hair === "braids"
    ? path(hair, "M13 23h5v13h-2v5h-3Zm25 0h5v18h-3v-5h-2Z")
      + rect(hairLight, 14, 29, 2, 2) + rect(hairLight, 40, 29, 2, 2)
      + rect("#c89973", 13, 37, 3, 2) + rect("#c89973", 40, 37, 3, 2) : "";
  const head = face + path(hairShade, HAIR_TOP[traits.hair])
    + `<g transform="translate(0 1)">${path(hair, HAIR_TOP[traits.hair])}</g>`
    + path(hairLight, HAIR_SHINE[traits.hair]) + eyes + accessory + braids;
  const body = legs + hairRear + arms + path(INK, OUTLINE) + rect(rear ? skinShade : skin, 25, 30, 6, 6)
    + path(cloth, OUTFIT_SHAPES[traits.outfit])
    + (rear ? rect(clothLight, 25, 36, 6, 1) + rect(clothShade, 19, 46, 18, 1) : outfitDetail(traits.outfit, clothShade, clothLight))
    + head;
  const offset = direction === "left" ? "translate(56 0) scale(-1 1)" : "";
  return `<g transform="translate(0 ${bob}) ${offset}">${body}</g>`;
}

function agentSvg(look: number) {
  const traits = characterTraits(look);
  const directions = ["front", "front", "back", "left", "right", "front"] as const;
  const steps = [1, 0, -1, 0];
  const defs: string[] = [];
  const frames: string[] = [];
  ART_ROWS.forEach((_, row) => {
    for (let col = 0; col < 4; col++) {
      const step = row === 0 || row === 5 ? 0 : steps[col];
      const frame = `f${row}-${step + 1}`;
      if (col !== 3 && (row !== 0 && row !== 5 || col === 0)) {
        defs.push(`<g id="${frame}">${drawFrame(traits, {direction:directions[row],step,seated:row === 5})}</g>`);
      }
      frames.push(`<use href="#${frame}" x="${col * ART_FRAME.w}" y="${row * ART_FRAME.h}"/>`);
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${4 * ART_FRAME.w}" height="${ART_ROWS.length * ART_FRAME.h}" shape-rendering="crispEdges"><defs>${defs.join("")}</defs>${frames.join("")}</svg>`;
}

export function characterArtResponse(pathname: string, method: string) {
  const match = /^([1-9][0-9]{3,4})\.svg$/.exec(pathname.slice(CHARACTER_ART_PATH.length));
  const look = Number(match?.[1]);
  if (!isGeneratedLook(look)) return new Response(null, {status:404});
  if (method !== "GET" && method !== "HEAD") return new Response(null, {status:405,headers:{Allow:"GET, HEAD"}});
  return new Response(method === "HEAD" ? null : agentSvg(look), {
    headers: {
      "Content-Type":"image/svg+xml; charset=utf-8",
      "Cache-Control":"public, max-age=31536000, immutable",
      "X-Content-Type-Options":"nosniff",
    },
  });
}

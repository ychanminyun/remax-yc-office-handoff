import { bridgeTaskWithCalendar, readBridgeCalendar } from "./bridge-calendar-context";
import { dialoguePrompt, type Dialogue, type Roster } from "./canvas-types";

const origin = "http://127.0.0.1:37881";
export function connectCanvasBridge(signal: AbortSignal) {
  const popup = window.open(
    origin + "/direct#" + encodeURIComponent(location.origin),
    "_blank",
    "popup,width=420,height=320",
  );
  if (!popup) throw Error("YC Office Bridge 팝업을 허용해 주세요.");
  let ticket = "";
  let resolve: (value: string) => void, reject: (reason: Error) => void;
  const pending = () =>
    new Promise<string>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
  const ready = pending();
  const receive = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== popup || !event.data)
      return;
    const msg = event.data;
    if (msg.type === "yc-ready" && !ticket) resolve("");
    if (msg.type === "yc-error") reject(Error(msg.error));
    if (msg.type === "yc-output" && ticket && msg.id === ticket) {
      if (typeof msg.result === "string" && msg.result.trim())
        resolve(msg.result.trim());
      else reject(Error(msg.error || "AI 응답이 없습니다."));
    }
  };
  let since = Date.now();
  const timer = setInterval(() => {
    if (popup.closed || Date.now() - since > (ticket ? 205000 : 20000))
      reject(Error("Bridge 실행 상태와 Codex 로그인을 확인해 주세요."));
  }, 300);
  const close = () => {
    clearInterval(timer);
    window.removeEventListener("message", receive);
    reject(Error("대화를 중지했습니다."));
    popup.close();
  };
  window.addEventListener("message", receive);
  signal.addEventListener("abort", close, { once: true });
  let calendar: ReturnType<typeof readBridgeCalendar> | undefined;
  return {
    ready,
    async run(d: Dialogue, roster: Roster) {
      const { speaker, side, task } = dialoguePrompt(d, roster);
      calendar ??= readBridgeCalendar(side);
      const taskWithCalendar = bridgeTaskWithCalendar(task,await calendar);
      if (signal.aborted || popup.closed) throw Error("대화를 중지했습니다.");
      const response = pending();
      ticket = crypto.randomUUID();
      since = Date.now();
      popup.postMessage(
        {
          type: "yc-work",
          id: ticket,
          employee: {
            ...speaker,
            team: side,
            room: "캔버스",
            role: speaker.name,
            manual: "",
          },
          task:taskWithCalendar,
          review: false,
          web: false,
        },
        origin,
      );
      return response;
    },
  };
}

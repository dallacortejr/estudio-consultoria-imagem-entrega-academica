import { useEffect, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";

const atlasUrl = "/copilota-passos.webp";
const stops = [160, 345, 535, 735, 945, 1150, 1345];
const frames = [2, 0, 1, 2, 3, 4, 5];
const stopTime = stops[stops.length - 1]!;
const greetingTime = 1560;

export function CopilotaLauncher({
  accountId,
  focusChat,
  startFicha,
  disabled,
}: {
  accountId: string;
  startFicha: (() => void) | undefined;
  disabled: boolean;
  focusChat: (() => void) | undefined;
}) {
  const greeting = startFicha
    ? "Clique aqui para eu te ajudar a preencher o restante das informações."
    : "Oi, estou aqui para te ajudar";
  const actor = useRef<HTMLSpanElement>(null);
  const speech = useRef<HTMLSpanElement>(null);
  const replay = useRef<() => void>(() => {});
  const directAction = startFicha ?? focusChat;
  const direct = Boolean(directAction);
  const Trigger = direct ? "button" : Dialog.Trigger;

  useEffect(() => {
    const figure = actor.current!;
    const bubble = speech.current!;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sessionKey = `copilota:entrada:v1:${accountId}`;
    let raf = 0;
    let ready = false;

    function pose(frame: number, offset: number) {
      figure.style.backgroundPosition = `${-96 * frame}px 0`;
      figure.style.transform = `translateX(${offset}px) scaleX(${frame < 5 ? -1 : 1})`;
    }

    function finish() {
      cancelAnimationFrame(raf);
      if (ready) pose(6, 0);
      bubble.textContent = greeting;
    }

    function play() {
      cancelAnimationFrame(raf);
      if (!ready || motion.matches) return finish();
      pose(6, 0);
      const travel =
        figure.parentElement!.getBoundingClientRect().right - figure.getBoundingClientRect().right;
      const start = performance.now();
      bubble.textContent = "";
      function draw(now: number) {
        const elapsed = Math.max(0, now - start);
        if (elapsed < stopTime) {
          const phase = stops.findIndex((end) => elapsed < end);
          pose(frames[phase]!, travel * (1 - elapsed / stopTime));
        } else {
          pose(6, 0);
          if (elapsed >= greetingTime) {
            bubble.textContent = greeting.slice(0, 1 + Math.floor((elapsed - greetingTime) / 48));
          }
        }
        if (bubble.textContent !== greeting) raf = requestAnimationFrame(draw);
      }
      draw(start);
    }

    const image = new Image();
    image.onload = () => {
      ready = true;
      figure.classList.add("has-frames");
      let seen = false;
      try {
        seen = sessionStorage.getItem(sessionKey) === "1";
        sessionStorage.setItem(sessionKey, "1");
      } catch {
        // O guia também funciona quando o navegador bloqueia o armazenamento da sessão.
      }
      if (seen) finish();
      else play();
    };
    image.onerror = finish;
    image.src = atlasUrl;
    replay.current = play;
    const onMotionChange = () => {
      if (motion.matches) finish();
    };
    motion.addEventListener("change", onMotionChange);
    return () => {
      cancelAnimationFrame(raf);
      image.onload = image.onerror = null;
      motion.removeEventListener("change", onMotionChange);
    };
  }, [accountId, direct, greeting]);

  return (
    <div className="copilota-stage">
      <Trigger
        type="button"
        className="copilota-icon"
        aria-label="Abrir Copilota"
        disabled={disabled}
        onClick={directAction}
      >
        <span className="copilota-speech" aria-hidden="true" ref={speech} />
        <span className="copilota-actor" aria-hidden="true" ref={actor} />
      </Trigger>
      <button type="button" className="copilota-replay" onClick={() => replay.current()}>
        Rever animação
      </button>
    </div>
  );
}

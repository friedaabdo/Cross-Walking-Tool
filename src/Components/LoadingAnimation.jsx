import { DotLottieReact, setWasmUrl } from "@lottiefiles/dotlottie-react";
import wasmUrl from "@lottiefiles/dotlottie-web/dotlottie-player.wasm?url";
import loadingAnimation from "../assets/loading.json";
import "./LoadingAnimation.css";

// The player's rendering engine is served with the app instead of from its default CDN (cdn.jsdelivr.net), so the
// animation works offline and doesn't depend on an outside server.
setWasmUrl(wasmUrl);

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Animation shown while the AI is reading a document or link, with a message under it.
// With "reduce motion" turned on in the system settings, it shows a still frame instead.
function LoadingAnimation({ message, size = 160 }) {
  const reduceMotion = prefersReducedMotion();

  return (
    <div className="loading-animation" role="status" aria-live="polite">
      <div className="loading-animation-player" style={{ width: size, height: (size * 3) / 4 }} aria-hidden="true">
        <DotLottieReact data={loadingAnimation} loop autoplay={!reduceMotion} />
      </div>
      {message ? <p className="loading-animation-message">{message}</p> : null}
    </div>
  );
}

export default LoadingAnimation;

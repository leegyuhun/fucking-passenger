// Boot: create the PlayCanvas application on the full-window canvas and start the S0 cabin. A browser without WebGL2
// gets a short message instead of a blank page.
import { Application, FILLMODE_FILL_WINDOW, RESOLUTION_AUTO } from 'playcanvas';
import { runGame } from './game/run';
import './style.css';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const fail = (text: string, cause: unknown) => {
  document.getElementById('loading')?.remove();
  canvas.hidden = true;
  const p = document.getElementById('error')!; p.hidden = false; p.textContent = text;
  console.error(cause);
};

try {
  const app = new Application(canvas, { graphicsDeviceOptions: { antialias: true, alpha: false } });
  if (app.graphicsDevice.deviceType !== 'webgl2') throw new Error('WebGL2 unavailable');
  app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(RESOLUTION_AUTO);
  runGame(app, canvas);
  app.start();
  document.getElementById('loading')?.remove();
} catch (cause) {
  fail('게임을 시작할 수 없습니다. 이 브라우저는 WebGL2 그래픽을 지원해야 합니다. 새로고침하거나 다른 브라우저로 열어 주세요.', cause);
}

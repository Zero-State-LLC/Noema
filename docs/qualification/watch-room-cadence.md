# WATCH room render cadence

The room stage now changes only the WebGL drawing buffer. The camera, DOM labels, touch targets, simulation clock, lights and resident asset selection stay independent of the scale. The overview is unchanged. This follows the [WebGL guidance on reducing back-buffer size](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices#consider_rendering_to_a_smaller_back_buffer).

## Policy

Start at the existing device pixel ratio (DPR) capped at 2. After eight consecutive intervals above 40 ms, lower the ratio by 0.25. Three stalls of at least 200 ms in five intervals trigger a 0.5 reduction. Gaps over two seconds reset the window. The floor is 1 on high-density displays, 0.75 at DPR 1, and never above the starting ratio. Allow two seconds after each change. Recover by 0.25 after 120 intervals at or below 36 ms with at most four misses. This allows recovery on 30 Hz displays. Pause, resize, visibility and WebGL restoration reset timing history. Reduced motion bypasses sampling. The change can soften the 3D image under load.

## Measurement protocol

Use an isolated WATCH replay with normal motion, six Foundry residents and no live stream. Use the same Chromium executable, 390 × 844 CSS viewport and DPR 1 for paired runs. Load the ten-district overview, enter Foundry, wait for all six room GLBs, then allow 4.3 seconds to settle. Record 15 seconds. Select Tallow, allow 3.5 seconds and record another 15 seconds. Use a fresh browser per trial. Keep screenshot capture, CI tasks and other renderers out of the timed windows.

For the local measurement only, intercept the Three vendor module in Playwright before navigation. Pass through the original module under a distinct query and serve this wrapper at its original URL. Avoid intercepting the pass-through query again. No instrumentation ships in the app.

```js
import { WebGLRenderer as Base } from "/assets/three-vendor.js?actual";
export * from "/assets/three-vendor.js?actual";
window.samples = [];
export class WebGLRenderer extends Base {
  constructor(options) {
    super(options);
    const render = this.render.bind(this);
    this.render = (scene, camera) => {
      const start = performance.now();
      render(scene, camera);
      const canvas = this.domElement;
      if (canvas.id === "watch-room-gl") {
        window.samples.push([start, performance.now() - start, canvas.id,
          canvas.width, canvas.height, this.info.render.calls, this.info.render.triangles]);
      }
    };
  }
}
```

Clear samples at the start of each measured window. Compute cadence as 1000 times the interval count divided by elapsed milliseconds from first to last start. Report the nearest-rank 95th percentile of consecutive start gaps. CPU submission time only covers the render call. Neither measure establishes presented FPS or GPU duration.

## Hardware acceptance

Repeat on a physical phone and GPU desktop. Record device, browser, display refresh, power mode, DPR, revision and scale transitions. Use the browser performance trace to check presented and dropped frames during room entry, idle, Follow, repair, orbit, resize and return. Inspect image clarity at both scale limits. Verify recovery, native label sharpness and stable resident identity. Target at least 30 FPS on supported phones and 60 FPS on suitable desktops. Leave both gates open until physical measurements exist.

## Local results

Chromium SwiftShader (CPU), Foundry replay. Rates are render starts per second. Gaps are milliseconds. Baseline bundle d27f3c832a98 at 96d9f198, final bundle c76fab0991c7. Tests ran sequentially. The final build has one measured window per view at each density. Do not treat differences as stable estimates.

| DPR 1 trial | Room rate | Room p95 gap | Follow rate | Follow p95 gap |
| --- | ---: | ---: | ---: | ---: |
| Baseline A | 2.12 | 1042 | 3.45 | 544 |
| Baseline B | 2.14 | 939 | 3.54 | 869 |
| Final | 2.75 | 846 | 5.45 | 357 |

At simulated DPR 2, use 22-second windows. The first adaptive trial (d6f129f143f2) stayed at width 780 through repeated stalls and recorded 0.89 room and 1.06 Follow. The final trial passed through width 585 to 390 and recorded 1.06 room and 3.71 Follow. Its room window includes transitions. The 95th percentile gaps were 2217 and 505 ms respectively. No physical device was available. The wider view still has severe stalls. The next investigation should isolate raster cost and model complexity with a hardware trace.

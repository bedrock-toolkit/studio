// A classic worker allows MediaPipe's Emscripten loader to use importScripts.
let detector;

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      const { PoseLandmarker } = await import("./assets/vision_bundle.mjs");
      const asset = (name) => new URL("./assets/" + name, self.location.href).href;
      detector = await PoseLandmarker.createFromOptions(
        {
          wasmLoaderPath: asset("vision_wasm_nosimd_internal.js"),
          wasmBinaryPath: asset("vision_wasm_nosimd_internal.wasm"),
        },
        {
          baseOptions: { modelAssetPath: asset("pose_landmarker_lite.task"), delegate: "CPU" },
          runningMode: "IMAGE",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          outputSegmentationMasks: false,
        },
      );
      self.postMessage({ loaded: true });
    } else if (data.type === "frame") {
      const result = detector.detect(data.image);
      self.postMessage({ landmarks: result.landmarks[0] ?? [] });
      result.close();
    }
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  } finally {
    data.image?.close();
  }
};

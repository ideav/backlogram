// Loaded only after explicit consent to the local model download.
import { CreateMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";
let engine;
export async function generate(prompt, progress) {
  if (!engine) {
    const gpu = await navigator.gpu?.requestAdapter();
    if (!gpu) throw Error("WebGPU");
    const id = "Qwen2.5-1.5B-Instruct-q4f32_1-MLC";
    const base = new URL("/aesli-qwen-v1/resolve/main/", location.origin).href;
    const preset = prebuiltAppConfig.model_list.find(
      (row) => row.model_id === id,
    );
    if (!preset) throw Error("Unknown model");
    engine = await CreateMLCEngine(
      id,
      {
        appConfig: {
          model_list: [
            { ...preset, model: base, model_lib: base + "model.wasm" },
          ],
        },
        initProgressCallback: ({ progress: ratio }) =>
          progress("Подготовка модели · " + Math.round(ratio * 100) + "%"),
      },
      { context_window_size: 2048 },
    );
  }
  progress("Составляем формулу на устройстве…");
  const answer = await engine.chat.completions.create({
    messages: [{ role: "user", content: prompt }],
    temperature: 0,
    max_tokens: 300,
    response_format: {
      type: "json_object",
      schema: JSON.stringify({
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          unit: { type: "string" },
          labels: { type: "array", items: { type: "string" } },
          expr: { type: "string" },
        },
        required: ["title", "unit", "labels", "expr"],
      }),
    },
  });
  return answer.choices[0].message.content;
}

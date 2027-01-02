// Loaded only after explicit consent to the local model download.
import { CreateMLCEngine } from "@mlc-ai/web-llm";
let engine;
export async function generate(prompt, progress) {
  if (!engine) {
    const gpu = await navigator.gpu?.requestAdapter();
    if (!gpu) throw Error("WebGPU");
    const format = gpu.features.has("shader-f16") ? "q4f16" : "q4f32";
    engine = await CreateMLCEngine(
      "Qwen2.5-1.5B-Instruct-" + format + "_1-MLC",
      {
        initProgressCallback: ({ text }) => progress(text),
      },
      { context_window_size: 2048 },
    );
  }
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

// RPC-контракт AB Lab (чистые данные, без зависимостей — используется в src/rpc.ts, src/index.ts и тестах).
export const RPC_ID = "u-ab-lab"
export const RPC_VERSION = 1
export const RPC_METHODS = ["status", "report", "saveConfig", "pause", "rate", "switchArm", "stopExperiment"]

const EMPTY_INPUT = { type: "object", additionalProperties: false }
const OBJECT_OUTPUT = { type: "object" }

export const RPC_DEFINITION = {
  id: RPC_ID,
  methods: {
    status: { input: EMPTY_INPUT, output: OBJECT_OUTPUT },
    report: { input: EMPTY_INPUT, output: OBJECT_OUTPUT },
    saveConfig: {
      input: {
        type: "object",
        properties: {
          testedPlugins: { type: "array", items: { type: "string" }, maxItems: 50 },
          blockTokens: { type: "number", minimum: 1000, maximum: 1000000000 },
          blockTasks: { type: "number", minimum: 0, maximum: 1000 },
          switchEveryMinutes: { type: "number", minimum: 0, maximum: 10080 },
          startArm: { type: "string", enum: ["A", "B"] },
          manageProjectConfig: { type: "boolean" },
          paused: { type: "boolean" },
          enabled: { type: "boolean" },
          promptPreviewChars: { type: "number", minimum: 0, maximum: 300 },
          profile: { type: "string", maxLength: 64 },
          pricing: {
            type: "object",
            properties: {
              input: { type: "number", minimum: 0, maximum: 1000000 },
              output: { type: "number", minimum: 0, maximum: 1000000 },
              cacheRead: { type: "number", minimum: 0, maximum: 1000000 },
              cacheWrite: { type: "number", minimum: 0, maximum: 1000000 },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      output: OBJECT_OUTPUT,
    },
    pause: {
      input: {
        type: "object",
        properties: { paused: { type: "boolean" } },
        required: ["paused"],
        additionalProperties: false,
      },
      output: OBJECT_OUTPUT,
    },
    rate: {
      input: {
        type: "object",
        properties: { rating: { type: "string", enum: ["good", "bad", "1", "2", "3", "4", "5"] } },
        required: ["rating"],
        additionalProperties: false,
      },
      output: OBJECT_OUTPUT,
    },
    switchArm: {
      input: {
        type: "object",
        properties: { arm: { type: "string", enum: ["A", "B"] } },
        additionalProperties: false,
      },
      output: OBJECT_OUTPUT,
    },
    stopExperiment: { input: EMPTY_INPUT, output: OBJECT_OUTPUT },
  },
  events: {},
}

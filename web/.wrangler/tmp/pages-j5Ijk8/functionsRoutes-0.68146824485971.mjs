import { onRequest as __api_triage_ts_onRequest } from "M:\\nocturnevet\\web\\functions\\api\\triage.ts"

export const routes = [
    {
      routePath: "/api/triage",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api_triage_ts_onRequest],
    },
  ]
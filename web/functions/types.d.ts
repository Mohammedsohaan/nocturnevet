export interface WorkersAIBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

export interface PagesEnv {
  AI?: WorkersAIBinding;
  WORKERS_AI_MODEL?: string;
}

export interface PagesEventContext<E = PagesEnv> {
  request: Request;
  env: E;
}

export type PagesFunction<E = PagesEnv> = (
  context: PagesEventContext<E>
) => Response | Promise<Response>;

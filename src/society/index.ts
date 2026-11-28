import type { Ctx } from "../core/api";
import { stubApi } from "../core/stub";

// STUB - replaced by the society module implementation.
export function install(ctx: Ctx): void {
  ctx.api.society = stubApi("society");
}

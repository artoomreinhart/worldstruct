import type { Ctx } from "../core/api";
import { stubApi } from "../core/stub";

// STUB - replaced by the military module implementation.
export function install(ctx: Ctx): void {
  ctx.api.military = stubApi("military");
}

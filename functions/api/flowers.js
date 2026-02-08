import { handleFlowers } from "../../shared/api.js";

export async function onRequest(context) {
  return handleFlowers(context.request, context.env || {});
}

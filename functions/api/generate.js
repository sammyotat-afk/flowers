import { handleGenerate } from "../../shared/api.js";

export async function onRequest(context) {
  return handleGenerate(context.request, context.env || {});
}

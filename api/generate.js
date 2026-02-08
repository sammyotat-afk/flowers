import { handleGenerate } from "../shared/api.js";

export const config = {
  runtime: "edge",
};

export default function handler(request) {
  return handleGenerate(request);
}

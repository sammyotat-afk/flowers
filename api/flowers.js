import { handleFlowers } from "../shared/api.js";

export const config = {
  runtime: "edge",
};

export default function handler(request) {
  return handleFlowers(request);
}

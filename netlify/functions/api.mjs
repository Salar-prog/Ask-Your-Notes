import { createAPI } from "../../server/api.mjs";

const handle = createAPI();
export default (request, context) => handle(request, context.ip);
export const config = { path: ["/api/config", "/proxy", "/proxy/*"] };

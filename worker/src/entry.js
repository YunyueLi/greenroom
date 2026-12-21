// Cloudflare transport stays at the runtime boundary; portable handlers remain testable.
import worker from "./index.js";
import {renderJobPage} from "./job-page.js";
export { AuthMailer } from "./auth-mailer.js";
export default {
  ...worker,
  fetch(request, env, ctx) {
    return worker.fetch(request, {...env, renderJobPage}, ctx);
  },
};

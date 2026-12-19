import { DurableObject } from 'cloudflare:workers';
import { handle } from './handler.js';
import * as store from './store.js';

export class AuthStore extends DurableObject {
  login(credentials) {
    return store.login(this.ctx.storage, this.env, credentials);
  }
  session(token) {
    return store.sessionSeconds(this.ctx.storage, token);
  }
  logout(token) {
    return store.logout(this.ctx.storage, token);
  }
}

export default { fetch: handle };

// Durable Objects and Google, in memory: enough to run the whole Worker in Node.

export function fakeEnv(classes) {
  const env = { KEY_SECRET: "ab".repeat(32) };
  const space = (make) => {
    const all = new Map();
    return {
      all,
      idFromName: (n) => n,
      get(name) {
        if (!all.has(name)) all.set(name, make({ storage: storage() }, env));
        const object = all.get(name);
        return { fetch: (url, init) => object.fetch(new Request(url, init)) };
      },
    };
  };
  env.WATCHES = space((s, e) => new classes.Watch(s, e));
  env.CODES = space((s) => new classes.Code(s));
  return env;
}

function storage() {
  const kept = new Map();
  return {
    kept,
    alarm: null,
    async get(k) {
      return structuredClone(kept.get(k));
    },
    async put(k, v) {
      for (const [name, value] of typeof k === "string" ? [[k, v]] : Object.entries(k)) kept.set(name, structuredClone(value));
    },
    async delete(k) {
      for (const name of [k].flat()) kept.delete(name);
    },
    async deleteAll() {
      kept.clear();
    },
    async setAlarm(at) {
      this.alarm = at;
    },
  };
}

/** Replaces fetch: answers for Google, and counts what it was asked. */
export function fakeGoogle(answers) {
  const asked = [];
  globalThis.fetch = async (url, init = {}) => {
    const at = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    asked.push({ url: at, body });
    if (at.startsWith("https://routes.googleapis.com/")) return answers.route(body);
    if (at.startsWith("https://maps.googleapis.com/")) return new Response("png", { status: answers.map ?? 200 });
    if (at in (answers.links ?? {})) return new Response(null, { status: 302, headers: { Location: answers.links[at] } });
    throw new Error(`Unexpected request to ${at}`);
  };
  return asked;
}

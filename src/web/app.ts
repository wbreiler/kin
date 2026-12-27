import { Hono } from "hono";
import { basicAuth } from "hono/basic-auth";
import { familyPage } from "./family";
import { createApiRoutes } from "./routes/api";
import { createAssetsRoutes } from "./routes/assets";

export function createApp(): Hono {
  const app = new Hono();

  app.route("/api", createApiRoutes());
  app.route("/", createAssetsRoutes());

  return app;
}

export function protectedApp(owner: string | undefined, family?: string) {
  if (!owner?.trim() || owner === family)
    throw new Error(
      "Set KIN_OWNER_PASSWORD and use a different KIN_FAMILY_PASSWORD if family access is enabled.",
    );
  const app = new Hono();
  app.use(async (c, next) => {
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    if (!["GET", "HEAD"].includes(c.req.method)) {
      const origin = c.req.header("Origin");
      if (
        c.req.header("Sec-Fetch-Site") === "cross-site" ||
        (origin && new URL(c.req.url).host !== URL.parse(origin)?.host)
      )
        return c.text("Cross-origin changes are disabled", 403);
    }
    await next();
    c.header("Cache-Control", "private, no-store");
  });
  if (family?.trim()) {
    app.get(
      "/family",
      basicAuth({ username: "family", password: family, realm: "Kin family" }),
      (c) => {
        c.header(
          "Content-Security-Policy",
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        );
        return c.html(familyPage());
      },
    );
  }
  app.use(
    "*",
    basicAuth({ username: "owner", password: owner, realm: "Kin owner" }),
  );
  app.route("/", createApp());
  return app;
}

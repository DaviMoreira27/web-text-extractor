import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { discoverAllUrls } from "./sitemap-discovery.ts";
import { producer } from "./queue/queue.config.ts";
import { writeFile } from "fs/promises";

const app = new Hono();

app.get("/urls", async (c) => {
  const url = new URL("https://www.nowfoods.com/");
  const allUrls = await discoverAllUrls(url);

  await writeFile("urls.txt", allUrls.join("\n"));

  // await producer.connect();
  // await producer.send({
  //   topic: "website-scraper",
  //   messages: allUrls.map((item) => ({ value: item })),
  // });

  return c.json({ urls: allUrls.length });
});

serve(
  {
    fetch: app.fetch,
    port: 3001,
  },
  (addr) => {
    console.log(
      `Server is available on the following address: http://localhost:${addr.port}`,
    );
  },
);

export default app;

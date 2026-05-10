import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import axios from "axios";
import { parseStringPromise } from "xml2js";
import AdmZip from "adm-zip";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route: Search arXiv
  app.get("/api/search", async (req, res) => {
    const { q, start = 0, max_results = 200, sort_by = "submittedDate", sort_order = "descending" } = req.query;
    const arxivUrl = `http://export.arxiv.org/api/query?search_query=${encodeURIComponent(q as string)}&start=${start}&max_results=${max_results}&sortBy=${sort_by}&sortOrder=${sort_order}`;

    const MAX_RETRIES = 3;
    let attempt = 0;

    const executeSearch = async () => {
      try {
        const response = await axios.get(arxivUrl);
        const result = await parseStringPromise(response.data);
        
        const entries = result.feed.entry || [];
        const papers = entries.map((entry: any) => ({
          id: entry.id[0].split("/abs/").pop().split("v")[0],
          full_id: entry.id[0].split("/abs/").pop(),
          title: entry.title[0].trim().replace(/\n/g, " "),
          summary: entry.summary[0].trim().replace(/\n/g, " "),
          authors: entry.author ? entry.author.map((a: any) => a.name[0]) : ["Unknown"],
          published: entry.published[0],
          updated: entry.updated[0],
          pdf_url: entry.link.find((l: any) => l.$.title === "pdf")?.$.href || ""
        }));

        const total = result.feed["opensearch:totalResults"]?.[0];
        const totalCount = (typeof total === 'object' ? total._ : total) || "0";

        res.json({ papers, total: totalCount });
      } catch (error: any) {
        if (error.response?.status === 429 && attempt < MAX_RETRIES) {
          attempt++;
          const delay = Math.pow(2, attempt) * 1000 + Math.random() * 1000;
          console.log(`arXiv 429 detected, retrying in ${delay.toFixed(0)}ms (Attempt ${attempt})`);
          setTimeout(executeSearch, delay);
          return;
        }

        console.error("Search error:", error.response?.status || error.message);
        if (error.response?.status === 429) {
          res.status(429).json({ error: "arXiv 服务器请求过于频繁，请稍候再试（1-2分钟后）。" });
        } else {
          res.status(500).json({ error: "Search failed" });
        }
      }
    };

    executeSearch();
  });

  // API Route: Download PDF Proxy
  app.get("/api/download", async (req, res) => {
    const { id, title } = req.query;
    if (!id) return res.status(400).send("ID required");

    const mirrors = [
      `http://xxx.itp.ac.cn/pdf/${id}.pdf`,
      `http://cn.arxiv.org/pdf/${id}.pdf`,
      `https://arxiv.org/pdf/${id}.pdf`
    ];

    for (const url of mirrors) {
      try {
        const response = await axios.get(url, { responseType: "stream", timeout: 10000 });
        if (response.status === 200) {
          res.setHeader("Content-Type", "application/pdf");
          res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(title as string || id as string)}.pdf"`);
          return response.data.pipe(res);
        }
      } catch (e) {}
    }
    res.status(404).send("PDF not found on any mirrors");
  });

  // API Route: Batch Download (ZIP)
  app.post("/api/batch-zip", async (req, res) => {
    const { papers, filename = "arxiv_batch" } = req.body;
    if (!papers || !Array.isArray(papers)) return res.status(400).send("Papers array required");

    const zip = new AdmZip();

    const fetchPromises = papers.map(async (paper: any) => {
      const id = paper.id;
      const mirrors = [
        `http://xxx.itp.ac.cn/pdf/${id}.pdf`,
        `http://cn.arxiv.org/pdf/${id}.pdf`,
        `https://arxiv.org/pdf/${id}.pdf`
      ];

      for (const url of mirrors) {
        try {
          const response = await axios.get(url, { responseType: "arraybuffer", timeout: 20000 });
          if (response.status === 200 && response.data.length > 1000) {
            const safeTitle = paper.title.substring(0, 100).replace(/[\\/:*?"<>|]/g, "_");
            zip.addFile(`${id}_${safeTitle}.pdf`, response.data);
            return;
          }
        } catch (e) {}
      }
    });

    try {
      await Promise.allSettled(fetchPromises);
      const zipBuffer = zip.toBuffer();
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}.zip"`);
      res.send(zipBuffer);
    } catch (error) {
      res.status(500).send("Batch download failed");
    }
  });


  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

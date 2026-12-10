import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { config } from "../config.js";
import type { DocumentService } from "../services/documents.js";
import { publicDoc } from "../services/documents.js";
import { HttpError } from "../util.js";

export function documentsRouter(docs: DocumentService) {
  const r = Router();
  // Memory storage: the original file never touches disk.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

  r.get("/", (req, res) => {
    res.json({ documents: docs.list(req.userId!) });
  });

  r.get("/version-candidate", (req, res) => {
    const filename = z.string().min(1).max(300).parse(req.query.filename);
    res.json({ candidate: docs.findVersionCandidate(req.userId!, filename) });
  });

  r.post("/", (req, res, next) => {
    upload.single("file")(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
          return next(new HttpError(413, `File is too large (max ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB).`));
        }
        return next(err);
      }
      try {
        if (!req.file) throw new HttpError(400, "No file uploaded");
        // multer decodes the filename as latin1; restore UTF-8 names.
        const originalname = Buffer.from(req.file.originalname, "latin1").toString("utf8");
        const replaces = typeof req.body?.replacesFamilyId === "string" && req.body.replacesFamilyId ? req.body.replacesFamilyId : undefined;
        const doc = docs.upload(req.userId!, { ...req.file, originalname }, replaces);
        res.status(202).json({ document: doc });
      } catch (e) {
        next(e);
      }
    });
  });

  r.get("/:id", (req, res) => {
    res.json({ document: publicDoc(docs.get(req.userId!, req.params.id)) });
  });

  r.get("/:id/chunks", (req, res) => {
    res.json({ chunks: docs.chunks(req.userId!, req.params.id) });
  });

  r.delete("/:id", (req, res) => {
    const scope = req.query.scope === "version" ? "version" : "all";
    res.json(docs.delete(req.userId!, req.params.id, scope));
  });

  return r;
}

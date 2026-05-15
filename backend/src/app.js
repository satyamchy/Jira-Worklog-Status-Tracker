import cors from "cors";
import express from "express";
import { getCorsOptions } from "./config/cors.js";
import routes from "./routes/index.js";
export const app = express();
app.use(cors(getCorsOptions()));
app.use(express.json());
app.use("/api/v1", routes);

app.use((err, _req, res, _next) => {
    const message = err instanceof Error ? err.message : "Internal server error";
    res.status(500).json({ message });
});

// Vercel serverless entry for GET /api/status.
const { isLive } = require("../lib/tryon");

module.exports = async (req, res) => {
  res.status(200).json({ mode: isLive() ? "live" : "demo", hasKey: isLive() });
};

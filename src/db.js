const { Pool } = require("pg");

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("❌ DATABASE_URL não está definida no .env");
}

const pool = new Pool({
  connectionString,
});

pool.on("error", (err) => {
  console.error("❌ Erro inesperado no PostgreSQL:", err);
});

module.exports = pool;
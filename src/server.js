require("dotenv").config();

const path = require("path");
const express = require("express");
const cors = require("cors");
const db = require("./db");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

/* ================= TABELAS ================= */

async function ensureTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.projects (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      cliente TEXT,
      numero_processo TEXT,
      tipo_acao TEXT,
      vara TEXT,
      tribunal TEXT,
      data_inicio DATE,
      observacoes TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // kind agora aceita mais tipos
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.calculations (
      id SERIAL PRIMARY KEY,
      project_id INT NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (
        kind IN (
          'simple',
          'compound',
          'fine_simple',
          'fine_compound',
          'discount',
          'correction'
        )
      ),
      principal NUMERIC(14,2) NOT NULL,
      rate NUMERIC(10,4) NOT NULL DEFAULT 0,      -- juros ao mês (%)
      months INT NOT NULL DEFAULT 0,
      fine_rate NUMERIC(10,4) NOT NULL DEFAULT 0, -- multa (%)
      correction_rate NUMERIC(10,4) NOT NULL DEFAULT 0, -- correção total no período (%)
      amount NUMERIC(14,2) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  console.log("✅ Tabelas OK");
}

/* ================= PROJECTS ================= */

app.get("/projects", async (req, res) => {
  const result = await db.query("SELECT * FROM public.projects ORDER BY id DESC");
  res.json(result.rows);
});

app.post("/projects", async (req, res) => {
  const {
    name,
    cliente,
    numero_processo,
    tipo_acao,
    vara,
    tribunal,
    data_inicio,
    observacoes
  } = req.body;

  if (!name) return res.status(400).json({ error: "Nome obrigatório" });

  const result = await db.query(
    `
    INSERT INTO public.projects
    (name, cliente, numero_processo, tipo_acao, vara, tribunal, data_inicio, observacoes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    RETURNING *
    `,
    [name, cliente, numero_processo, tipo_acao, vara, tribunal, data_inicio, observacoes]
  );

  res.status(201).json(result.rows[0]);
});

app.put("/projects/:id", async (req, res) => {
  const { id } = req.params;

  const {
    name,
    cliente,
    numero_processo,
    tipo_acao,
    vara,
    tribunal,
    data_inicio,
    observacoes
  } = req.body;

  const result = await db.query(
    `
    UPDATE public.projects
    SET name=$1,
        cliente=$2,
        numero_processo=$3,
        tipo_acao=$4,
        vara=$5,
        tribunal=$6,
        data_inicio=$7,
        observacoes=$8
    WHERE id=$9
    RETURNING *
    `,
    [name, cliente, numero_processo, tipo_acao, vara, tribunal, data_inicio, observacoes, id]
  );

  res.json(result.rows[0]);
});

app.delete("/projects/:id", async (req, res) => {
  const { id } = req.params;
  await db.query("DELETE FROM public.projects WHERE id=$1", [id]);
  res.json({ ok: true });
});

/* ================= CALCULATIONS ================= */

function round2(v) {
  return Number(Number(v).toFixed(2));
}

function ensureNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function calcAmount({ kind, principal, rate, months, fine_rate, correction_rate }) {
  const p = principal;
  const juros = rate / 100;
  const multa = fine_rate / 100;
  const correcao = correction_rate / 100;
  const n = months;

  switch (kind) {
    case "simple": {
      return round2(p + (p * juros * n));
    }
    case "compound": {
      return round2(p * Math.pow(1 + juros, n));
    }
    case "fine_simple": {
      // aplica multa uma vez e juros simples sobre o principal
      const base = p + (p * multa);
      const total = base + (p * juros * n);
      return round2(total);
    }
    case "fine_compound": {
      // multa uma vez + juros compostos sobre o principal
      const base = p + (p * multa);
      const total = base + (p * (Math.pow(1 + juros, n) - 1));
      return round2(total);
    }
    case "discount": {
      // desconto único no principal
      return round2(p - (p * multa)); // reutiliza fine_rate como "desconto %"
    }
    case "correction": {
      // correção total no período, ex: 12% no total
      return round2(p + (p * correcao));
    }
    default:
      return null;
  }
}

app.get("/projects/:id/calculations", async (req, res) => {
  const { id } = req.params;

  const result = await db.query(
    `SELECT * FROM public.calculations
     WHERE project_id = $1
     ORDER BY id DESC`,
    [id]
  );

  res.json(result.rows);
});

app.post("/projects/:id/calculations", async (req, res) => {
  const { id } = req.params;

  const kind = req.body.kind;
  const principal = ensureNumber(req.body.principal);
  const rate = ensureNumber(req.body.rate) ?? 0;
  const months = ensureNumber(req.body.months) ?? 0;
  const fine_rate = ensureNumber(req.body.fine_rate) ?? 0;
  const correction_rate = ensureNumber(req.body.correction_rate) ?? 0;

  if (!kind) return res.status(400).json({ error: "kind é obrigatório" });
  if (principal == null) return res.status(400).json({ error: "principal é obrigatório" });

  const validKinds = ["simple","compound","fine_simple","fine_compound","discount","correction"];
  if (!validKinds.includes(kind)) {
    return res.status(400).json({ error: "kind inválido" });
  }

  // validações por tipo
  if (["simple","compound","fine_simple","fine_compound"].includes(kind)) {
    if (ensureNumber(req.body.rate) == null) return res.status(400).json({ error: "rate é obrigatório" });
    if (ensureNumber(req.body.months) == null) return res.status(400).json({ error: "months é obrigatório" });
  }

  if (["fine_simple","fine_compound","discount"].includes(kind)) {
    if (ensureNumber(req.body.fine_rate) == null) return res.status(400).json({ error: "fine_rate é obrigatório" });
  }

  if (kind === "correction") {
    if (ensureNumber(req.body.correction_rate) == null) {
      return res.status(400).json({ error: "correction_rate é obrigatório" });
    }
  }

  const amount = calcAmount({ kind, principal, rate, months, fine_rate, correction_rate });
  if (amount == null) return res.status(400).json({ error: "Não foi possível calcular" });

  const result = await db.query(
    `INSERT INTO public.calculations
     (project_id, kind, principal, rate, months, fine_rate, correction_rate, amount)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING *`,
    [id, kind, principal, rate, Math.trunc(months), fine_rate, correction_rate, amount]
  );

  res.status(201).json(result.rows[0]);
});

app.delete("/calculations/:id", async (req, res) => {
  const { id } = req.params;
  await db.query("DELETE FROM public.calculations WHERE id=$1", [id]);
  res.json({ ok: true });
});

/* ================= START ================= */

const port = process.env.PORT || 3000;

ensureTables().then(() => {
  app.listen(port, () => {
    console.log(`🚀 Servidor rodando em http://localhost:${port}`);
  });
});
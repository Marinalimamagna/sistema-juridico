const $ = (sel) => document.querySelector(sel);
const API = "";
let editingId = null;

function toast(msg) {
  const el = $("#toast");
  if (!el) return alert(msg);
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2000);
}

function moneyBR(v) {
  return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function kindLabel(kind) {
  const map = {
    simple: "Juros Simples",
    compound: "Juros Compostos",
    fine_simple: "Multa + Juros Simples",
    fine_compound: "Multa + Juros Compostos",
    discount: "Desconto (%)",
    correction: "Correção Monetária",
  };
  return map[kind] || kind;
}

/* ===========================
   CAMPOS DINÂMICOS
=========================== */
function setCalcFields(kind) {
  const needRate = ["simple", "compound", "fine_simple", "fine_compound"].includes(kind);
  const needMonths = ["simple", "compound", "fine_simple", "fine_compound"].includes(kind);
  const needFine = ["fine_simple", "fine_compound", "discount"].includes(kind);
  const needCorrection = ["correction"].includes(kind);

  $("#fieldRate").style.display = needRate ? "block" : "none";
  $("#fieldMonths").style.display = needMonths ? "block" : "none";
  $("#fieldFine").style.display = needFine ? "block" : "none";
  $("#fieldCorrection").style.display = needCorrection ? "block" : "none";

  $("#rate").required = needRate;
  $("#months").required = needMonths;
  $("#fine_rate").required = needFine;
  $("#correction_rate").required = needCorrection;

  if (!needRate) $("#rate").value = "";
  if (!needMonths) $("#months").value = "";
  if (!needFine) $("#fine_rate").value = "";
  if (!needCorrection) $("#correction_rate").value = "";
}

/* ===========================
   PROCESSOS
=========================== */
async function fetchProjects() {
  const res = await fetch(`${API}/projects`);
  return res.json();
}

async function loadProjects() {
  const list = await fetchProjects();
  renderTable(list);
  renderSelect(list);
  await loadHistoryForSelectedProject();
}

function renderSelect(list) {
  const select = $("#projectSelect");
  if (!select) return;

  if (!list.length) {
    select.innerHTML = "";
    $("#historyList").innerHTML = `<div style="padding:18px;">Crie um processo para começar.</div>`;
    return;
  }

  select.innerHTML = list
    .map(
      (p) => `<option value="${p.id}">#${p.id} - ${p.name} (${p.cliente || "Sem cliente"})</option>`
    )
    .join("");
}

function renderTable(list) {
  const tbody = $("#tbody");
  if (!tbody) return;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="5">Nenhum processo.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(p => `
    <tr>
      <td>${p.id}</td>
      <td>${p.name}</td>
      <td>${p.cliente || "-"}</td>
      <td>${p.tipo_acao || "-"}</td>
      <td>
        <button class="btn small" type="button" onclick="editProject(${p.id})">Editar</button>
        <button class="btn small danger" type="button" onclick="deleteProject(${p.id})">Excluir</button>
      </td>
    </tr>
  `).join("");
}

function editProject(id) {
  const row = window.__projects?.find(p => p.id === id);
  if (!row) return;

  editingId = id;

  $("#name").value = row.name || "";
  $("#cliente").value = row.cliente || "";
  $("#numero_processo").value = row.numero_processo || "";
  $("#tipo_acao").value = row.tipo_acao || "";
  $("#vara").value = row.vara || "";
  $("#tribunal").value = row.tribunal || "";
  $("#data_inicio").value = row.data_inicio ? row.data_inicio.split("T")[0] : "";
  $("#observacoes").value = row.observacoes || "";

  $("#btnSaveProject").textContent = "Atualizar Processo";
}

async function deleteProject(id) {
  if (!confirm("Excluir processo?")) return;
  await fetch(`${API}/projects/${id}`, { method: "DELETE" });
  toast("Processo excluído");
  loadProjects();
}

async function saveProject(e) {
  e.preventDefault();

  const payload = {
    name: $("#name").value,
    cliente: $("#cliente").value,
    numero_processo: $("#numero_processo").value,
    tipo_acao: $("#tipo_acao").value,
    vara: $("#vara").value,
    tribunal: $("#tribunal").value,
    data_inicio: $("#data_inicio").value,
    observacoes: $("#observacoes").value
  };

  if (editingId) {
    await fetch(`${API}/projects/${editingId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    editingId = null;
    $("#btnSaveProject").textContent = "Salvar Processo";
    toast("Processo atualizado");
  } else {
    await fetch(`${API}/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    toast("Processo criado");
  }

  $("#formCreate").reset();
  loadProjects();
  return false;
}

/* ===========================
   HISTÓRICO
=========================== */
async function fetchHistory(projectId) {
  const res = await fetch(`${API}/projects/${projectId}/calculations`);
  return res.json();
}

function renderHistory(list) {
  const box = $("#historyList");
  if (!box) return;

  if (!list || !list.length) {
    box.innerHTML = `<div class="muted" style="padding:18px;">Nenhum cálculo salvo para este processo.</div>`;
    return;
  }

  box.innerHTML = `
    <div class="history-list">
      ${list.map(c => {
        const extras = [];

        if (["simple","compound","fine_simple","fine_compound"].includes(c.kind)) {
          extras.push(`Juros: ${Number(c.rate)}% a.m.`);
          extras.push(`Meses: ${c.months}`);
        }
        if (["fine_simple","fine_compound","discount"].includes(c.kind)) {
          extras.push(`Multa/Desc.: ${Number(c.fine_rate)}%`);
        }
        if (c.kind === "correction") {
          extras.push(`Correção: ${Number(c.correction_rate)}%`);
        }

        return `
          <div class="history-item">
            <div class="history-top">
              <div>
                <div class="badge ${c.kind}">${kindLabel(c.kind)}</div>
                <div class="history-title">${moneyBR(c.amount)}</div>
                <div class="history-sub">
                  Principal: ${moneyBR(c.principal)} • ${extras.join(" • ")}
                </div>
                <div class="muted" style="margin-top:6px; font-size:12px;">
                  ${new Date(c.created_at).toLocaleString("pt-BR")}
                </div>
              </div>

              <button class="btn small danger" type="button" onclick="deleteCalc(${c.id})">
                Excluir
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

async function loadHistoryForSelectedProject() {
  const projectId = $("#projectSelect")?.value;
  if (!projectId) {
    $("#historyList").innerHTML = `<div style="padding:18px;">Selecione um processo...</div>`;
    return;
  }
  const list = await fetchHistory(projectId);
  renderHistory(list);
}

async function deleteCalc(id) {
  if (!confirm("Excluir este cálculo?")) return;
  await fetch(`${API}/calculations/${id}`, { method: "DELETE" });
  toast("Cálculo excluído");
  loadHistoryForSelectedProject();
}

/* ===========================
   SALVAR CÁLCULO (INLINE)
=========================== */
async function saveCalc(e) {
  e.preventDefault();

  const projectId = $("#projectSelect")?.value;
  if (!projectId) {
    toast("Selecione um processo primeiro");
    return false;
  }

  const payload = {
    kind: $("#kind").value,
    principal: $("#principal").value,
    rate: $("#rate").value,
    months: $("#months").value,
    fine_rate: $("#fine_rate").value,
    correction_rate: $("#correction_rate").value,
  };

  const res = await fetch(`${API}/projects/${projectId}/calculations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    alert(data.error || "Erro ao salvar cálculo");
    return false;
  }

  $("#formCalc").reset();
  setCalcFields($("#kind").value);
  toast("Cálculo salvo");
  loadHistoryForSelectedProject();
  return false;
}

/* ===========================
   INIT
=========================== */
document.addEventListener("DOMContentLoaded", async () => {
  // guarda lista de projetos para o editar()
  const projects = await fetchProjects();
  window.__projects = projects;

  setCalcFields($("#kind").value);

  renderTable(projects);
  renderSelect(projects);
  await loadHistoryForSelectedProject();
});

// expõe funções para o HTML inline
window.loadProjects = async () => {
  const projects = await fetchProjects();
  window.__projects = projects;
  renderTable(projects);
  renderSelect(projects);
  await loadHistoryForSelectedProject();
};
window.loadHistoryForSelectedProject = loadHistoryForSelectedProject;
window.setCalcFields = setCalcFields;
window.saveCalc = saveCalc;
window.saveProject = saveProject;
window.editProject = editProject;
window.deleteProject = deleteProject;
window.deleteCalc = deleteCalc;
document.getElementById("btnRefresh")
  ?.addEventListener("click", async () => {
    await loadProjects();
  });
const DEFAULT_STATE = {
  config: {
    matkul: "Pengantar Ilmu Administrasi Negara",
    kelas: "A",
    semester: "Ganjil 2026/2027",
    tanggal: "2026-12-28",
    jamMulai: "08:00",
    durasiMenit: 60,
    pinDosen: "DOSEN2026",
    webhookUrl: ""
  },
  allowedNpm: {
    "241011001": "Siti Aminah",
    "241011002": "Budi Santoso",
    "241011003": "Rina Kusuma"
  },
  questions: [
    { id: "Q1", type: "short", prompt: "Sebutkan istilah klasik administrasi publik yang merujuk pada fungsi POSDCORB menurut Luther Gulick.", keywords: ["posdcorb", "luther gulick"], weight: 20 },
    { id: "Q2", type: "short", prompt: "Apa sebutan konsep birokrasi ideal berbasis aturan, hierarki, dan meritokrasi yang dipopulerkan Max Weber?", keywords: ["birokrasi rasional", "legal rasional", "weberian", "max weber"], weight: 20 },
    { id: "Q3", type: "essay", prompt: "Jelaskan perbedaan mendasar antara Administrasi Publik (Negara) dan Administrasi Niaga (Bisnis) dari sisi tujuan, orientasi layanan, dan akuntabilitas.", keywords: ["kepentingan publik", "pelayanan publik", "profit", "keuntungan", "akuntabilitas", "transparansi"], weight: 30 },
    { id: "Q4", type: "essay", prompt: "Analisis tantangan penerapan prinsip Good Governance dalam birokrasi pemerintahan daerah di Indonesia saat ini.", keywords: ["partisipasi", "transparansi", "akuntabilitas", "supremasi hukum", "digitalisasi", "korupsi"], weight: 30 }
  ],
  submissions: []
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

async function readState(db) {
  const row = await db.prepare("SELECT data FROM app_state WHERE id = ?").bind("main").first();
  if (!row) return { state: structuredClone(DEFAULT_STATE), initialized: false };
  try {
    const parsed = JSON.parse(row.data);
    return {
      state: {
        config: { ...DEFAULT_STATE.config, ...(parsed.config || {}) },
        allowedNpm: parsed.allowedNpm || {},
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
        submissions: Array.isArray(parsed.submissions) ? parsed.submissions : []
      },
      initialized: true
    };
  } catch {
    return { state: structuredClone(DEFAULT_STATE), initialized: false };
  }
}

async function writeState(db, state) {
  await db.prepare(`
    INSERT INTO app_state (id, data, updated_at)
    VALUES ('main', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = CURRENT_TIMESTAMP
  `).bind(JSON.stringify(state)).run();
}

function validAdminPin(currentState, pin) {
  const expected = currentState.config?.pinDosen || "DOSEN2026";
  return typeof pin === "string" && pin.length > 0 && pin === expected;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: {
          "Access-Control-Allow-Origin": url.origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Admin-Pin"
        }});
      }

      if (url.pathname === "/api/state" && request.method === "GET") {
        const { state, initialized } = await readState(env.DB);
        const publicState = structuredClone(state);
        if (publicState.config) publicState.config.pinDosen = "";
        return json({ ok: true, initialized, state: publicState });
      }

      if (url.pathname === "/api/admin/login" && request.method === "POST") {
        let body;
        try { body = await request.json(); } catch { return json({ ok: false, error: "JSON tidak valid." }, 400); }
        const { state } = await readState(env.DB);
        return validAdminPin(state, body.pin)
          ? json({ ok: true })
          : json({ ok: false, error: "PIN dosen tidak sesuai." }, 401);
      }

      if (url.pathname === "/api/admin/state" && request.method === "POST") {
        const { state: current } = await readState(env.DB);
        const pin = request.headers.get("X-Admin-Pin") || "";
        if (!validAdminPin(current, pin)) return json({ ok: false, error: "Otorisasi dosen gagal. Silakan login ulang." }, 401);
        let incoming;
        try { incoming = await request.json(); } catch { return json({ ok: false, error: "JSON tidak valid." }, 400); }
        if (!incoming || typeof incoming !== "object" || !incoming.config || !incoming.allowedNpm || !Array.isArray(incoming.questions)) {
          return json({ ok: false, error: "Struktur data aplikasi tidak lengkap." }, 400);
        }
        const clean = {
          config: { ...DEFAULT_STATE.config, ...incoming.config },
          allowedNpm: incoming.allowedNpm,
          questions: incoming.questions,
          submissions: Array.isArray(incoming.submissions) ? incoming.submissions : []
        };
        await writeState(env.DB, clean);
        return json({ ok: true, message: "Data berhasil disimpan." });
      }

      if (url.pathname === "/api/submissions" && request.method === "POST") {
        let record;
        try { record = await request.json(); } catch { return json({ ok: false, error: "JSON tidak valid." }, 400); }
        if (!record || !record.npm || !record.timestamp || !Array.isArray(record.breakdown)) {
          return json({ ok: false, error: "Data hasil ujian tidak lengkap." }, 400);
        }
        const { state } = await readState(env.DB);
        state.submissions.push(record);
        await writeState(env.DB, state);
        return json({ ok: true, message: "Hasil ujian tersimpan." });
      }

      return json({ ok: false, error: "Endpoint tidak ditemukan." }, 404);
    }

    return env.ASSETS.fetch(request);
  }
};

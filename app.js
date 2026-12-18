(() => {
  const $ = id => document.getElementById(id);
  const SECTIONS = {
    home:     { intro: "Stories about their life: where they were born, their work, their faith, what they taught us.", add: "Add a story", title: "Title (optional)", body: "The story" },
    programme: { intro: "Order of service for the memorial, Sunday 27 December 2026.", add: "Add a programme item", title: "Programme item, e.g. Entrance hymn", body: "Details / person responsible (optional)" },
    gallery:  { intro: "Family photos, old and new. Please say who is in the photo and the year, if you know.", add: "Add a photo", title: "Year or occasion (optional)", body: "Who is in the photo?" },
    family:   { intro: "Children, grandchildren and great-grandchildren. Add your household.", add: "Add family members", title: "Household, e.g. Family of ...", body: "Names and how they are related" },
    tributes: { intro: "Your messages and memories of Mikael and Magdalena.", add: "Add a tribute", title: "Title (optional)", body: "Your message" }
  };
  let section = "home", editing = null, userId = null, isAdmin = false, isFamily = false, isTreasurer = false, loadNo = 0, gift = null, fund = null, progPosts = [];

  const say = text => { $("status").textContent = text; };
  const cfg = window.CONFIG;
  if (!window.supabase) return say("Could not load. Check your internet and refresh.");
  if (!cfg.SUPABASE_URL.startsWith("http")) return say("Setup needed: add your Supabase URL and key in config.js.");
  const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text) e.textContent = text;   // textContent: posts can never run as code
    if (cls) e.className = cls;
    return e;
  };
  const photoUrl = path => db.storage.from("photos").getPublicUrl(path).data.publicUrl;

  async function whoAmI() {
    const { data } = await db.auth.getSession();
    userId = data.session?.user.id ?? null;
    isAdmin = isFamily = isTreasurer = false;
    if (userId) {
      isAdmin = (await db.rpc("is_admin")).data === true;
      isFamily = (await db.rpc("is_family")).data === true;
      isTreasurer = (await db.rpc("is_treasurer")).data === true;
    }
    $("adminBtn").textContent = isAdmin ? "Sign out (admin)" : isTreasurer ? "Sign out (treasurer)" : "Admin / Treasurer sign in";
    $("accountBtn").hidden = !isAdmin;
    $("noticeBtn").hidden = !isAdmin;
    $("cdShareBtn").hidden = !isAdmin;
    if (isAdmin) loadStats(); else $("stats").hidden = true;
  }

  async function load() {
    const mine = ++loadNo;
    const canSee = isFamily || isTreasurer;
    $("contribTab").hidden = !canSee;
    if (section === "contribute" && !canSee) section = "home";
    $("fund").hidden = section !== "contribute";
    $("familyBtn").hidden = isFamily || isAdmin;
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.s === section));
    if (section === "contribute") return loadFund(mine);
    const s = SECTIONS[section];
    $("intro").textContent = s.intro;
    $("hero").hidden = section !== "home";
    $("addBtn").textContent = "+ " + s.add;
    // Visitors only read; family members get the Add and Edit buttons
    $("addBtn").hidden = !(isFamily || isAdmin);
    $("familyBtn").hidden = isFamily || isAdmin;
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.s === section));
    $("list").replaceChildren();
    say("Loading…");
    let q = db.from("posts").select("*").eq("section", section);
    q = section === "programme" ? q.order("sort_order", { ascending: true }).order("created_at", { ascending: true }) : q.order("created_at", { ascending: false });
    let { data, error } = await q;
    if (error && section === "programme") {   // the programme.sql step has not been run yet: fall back to the old order
      ({ data, error } = await db.from("posts").select("*").eq("section", section).order("created_at", { ascending: true }));
    }
    if (mine !== loadNo) return;   // another tab was opened meanwhile
    if (error) return say("Could not load posts. Check your internet and refresh.");
    say(data.length ? "" : isFamily || isAdmin ? "Nothing here yet. Be the first to add." : "Nothing here yet.");
    if (section === "programme") {
      progPosts = data.filter(p => !p.image_path);
      const parts = [];
      if (progPosts.length) parts.push(progTable(progPosts));
      parts.push(...data.filter(p => p.image_path).map(card));
      $("list").replaceChildren(...parts);
    } else {
      progPosts = [];
      $("list").replaceChildren(...data.map(card));
    }
    // Everyone can save the programme picture; Print and Share on WhatsApp are for the family
    const kin = isFamily || isAdmin || isTreasurer;
    $("progTools").hidden = !progPosts.length;
    [...$("progTools").children].forEach((b, i) => { b.hidden = i !== 1 && !kin; });
  }

  // A proper in-page question box (instead of the browser pop-up): it stays open until OK or Cancel
  const ask = (title, help, opts = {}) => new Promise(resolve => {
    const box = $("askBox"), line = $("askInput"), area = $("askArea"), f = opts.long ? area : line;
    $("askTitle").textContent = title; $("askHelp").textContent = help || "";
    line.hidden = !!opts.long; area.hidden = !opts.long;
    f.value = opts.value || ""; f.maxLength = opts.max || 100;
    let done = false;
    const finish = v => { if (done) return; done = true; box.close(); if (document.activeElement) document.activeElement.blur(); resolve(v); };
    $("askForm").onsubmit = e => { e.preventDefault(); finish(f.value); };
    $("askCancel").onclick = () => finish(null);
    box.onclose = () => finish(null);
    box.showModal(); f.focus();
  });
  const money = n => "KSh " + Number(n).toLocaleString("en-KE");
  // An amount cell: small "KSh" in front of the number
  const kshCell = (tag, n, cls) => { const c = document.createElement(tag); c.className = cls || ""; const k = document.createElement("span"); k.className = "ksh"; k.textContent = "KSh "; c.append(k, Number(n).toLocaleString("en-US")); return c; };
  const num = n => Number(n).toLocaleString("en-US");

  async function loadFund(mine) {
    $("intro").textContent = "Family contributions towards the memorial. Send by M-Pesa, and the treasurer records what each person has paid.";
    $("hero").hidden = $("addBtn").hidden = true;
    $("list").replaceChildren();
    $("fund").replaceChildren();
    say("Loading…");
    const [info, gifts] = await Promise.all([
      db.from("fund").select("*").single(),
      db.from("contributions").select("*").order("created_at", { ascending: true })
    ]);
    if (mine !== loadNo) return;
    if (info.error || gifts.error) return say("Could not load contributions. Check your internet and refresh.");
    fund = info.data;
    say(gifts.data.length ? "" : "No contributions recorded yet.");

    const box = el("article");
    box.append(el("h3", "Treasurer: " + (fund.treasurer_name || "not set")));
    if (fund.phone) {
      box.append(el("p", "M-Pesa number: " + fund.phone + (fund.phone_name ? " (" + fund.phone_name + ")" : "")));
      box.append(el("p", "Check the name M-Pesa shows before you enter your PIN.", "meta"));
      const copy = el("button", "Copy number");
      copy.onclick = () => navigator.clipboard.writeText(fund.phone).then(() => { copy.textContent = "Copied"; }, () => alert(fund.phone));
      box.append(copy);
    }
    const pledgedTotal = gifts.data.reduce((t, g) => t + g.pledge, 0);
    const paidTotal = gifts.data.reduce((t, g) => t + g.amount, 0);
    const balanceTotal = gifts.data.reduce((t, g) => t + Math.max(g.pledge - g.amount, 0), 0);
    const sums = el("div", "", "sums");
    const sumLine = (label, value, cls) => { const r = el("div", "", "sumline" + (cls ? " " + cls : "")); r.append(el("span", label), el("strong", value)); sums.append(r); };
    sumLine("Paid so far", money(paidTotal), "paid");
    sumLine("Pledged", money(pledgedTotal));
    sumLine("Balance", money(balanceTotal), "bal");
    if (fund.target) sumLine("Target", money(fund.target));
    box.append(sums);
    $("fund").append(box);

    if (isTreasurer) {
      const row = el("div", "", "row");
      const add = el("button", "+ Record a contribution", "primary"), details = el("button", "Edit treasurer details");
      add.onclick = () => openGift(null);
      details.onclick = () => {
        const f = $("fundForm");
        for (const k of ["treasurer_name", "phone", "phone_name", "target"]) f[k].value = fund[k];
        $("fundError").textContent = "";
        $("fundBox").showModal();
      };
      row.append(add, details);
      $("fund").append(row);
    }

    if (gifts.data.length) {
      const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      const bal = g => Math.max(g.pledge - g.amount, 0);
      const num = n => Number(n).toLocaleString("en-US");
      const share = el("div", "", "row sharerow");
      const csvBtn = el("button", "⬇ Excel"), textBtn = el("button", "📋 Copy text"), shareBtn = el("button", "📤 Share on WhatsApp", "primary"), pngBtn = el("button", "⬇ Photo");
      // Draws the contributions table as a picture (canvas), used for the PNG and the PDF
      const drawSheet = () => {
        const W = 1000, S = 2, rowH = 52, cols = [60, 300, 190, 150, 150, 150];
        const H = 170 + 50 + gifts.data.length * rowH + 56 + 60;
        const c = document.createElement("canvas"); c.width = W * S; c.height = H * S;
        const x = c.getContext("2d"); x.scale(S, S);
        x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
        x.fillStyle = "#0e0e12"; x.fillRect(0, 0, W, 8);
        x.fillStyle = "#c9a24b"; x.fillRect(0, 8, W, 4);
        x.textBaseline = "middle"; x.fillStyle = "#0e0e12";
        x.font = "700 34px Georgia, serif"; x.fillText("Mikael & Magdalena Oyugi", 40, 55);
        x.font = "600 22px Arial, sans-serif"; x.fillStyle = "#7a5c12"; x.fillText("Family memorial contributions, as at " + today, 40, 95);
        x.font = "18px Arial, sans-serif"; x.fillStyle = "#444";
        x.fillText("Treasurer: " + (fund.treasurer_name || "-") + (fund.phone ? "   M-Pesa: " + fund.phone : ""), 40, 130);
        const left = 40, tw = cols.reduce((p, q) => p + q, 0) * (W - 80) / 1000;
        const widths = cols.map(q => q * (W - 80) / 1000);
        let y = 170;
        const cell = (txt, i, yy, align) => {
          const x0 = left + widths.slice(0, i).reduce((p, q) => p + q, 0);
          x.textAlign = align || "left";
          x.fillText(String(txt), align === "right" ? x0 + widths[i] - 12 : x0 + 12, yy + rowH / 2, widths[i] - 20);
          x.textAlign = "left";
        };
        x.fillStyle = "#0e0e12"; x.fillRect(left, y, tw, 50);
        x.fillStyle = "#e8c872"; x.font = "700 18px Arial, sans-serif";
        ["No.", "Name", "Position", "Pledged", "Paid", "Balance"].forEach((h, i) => { x.save(); const yy = y - 1; cell(h, i, yy, i > 2 ? "right" : "left"); x.restore(); });
        y += 50;
        gifts.data.forEach((g, i) => {
          x.fillStyle = i % 2 ? "#faf5e6" : "#fff"; x.fillRect(left, y, tw, rowH);
          x.fillStyle = "#111"; x.font = "18px Arial, sans-serif";
          cell(i + 1, 0, y); cell(g.name, 1, y); cell(g.family_position || "", 2, y);
          cell(num(g.pledge), 3, y, "right"); cell(num(g.amount), 4, y, "right");
          if (bal(g)) { x.fillStyle = "#b3261e"; cell(num(bal(g)), 5, y, "right"); }
          else { x.fillStyle = "#1b7a3a"; x.font = "700 18px Arial, sans-serif"; cell("Cleared", 5, y, "right"); }
          y += rowH;
        });
        x.fillStyle = "#c9a24b"; x.fillRect(left, y, tw, 56);
        x.fillStyle = "#0e0e12"; x.font = "700 20px Arial, sans-serif";
        cell("TOTALS", 1, y + 2);
        cell(num(pledgedTotal), 3, y + 2, "right"); cell(num(paidTotal), 4, y + 2, "right"); cell(num(balanceTotal), 5, y + 2, "right");
        x.strokeStyle = "#e6d29a"; x.lineWidth = 1; x.strokeRect(left, 170, tw, y + 56 - 170);
        x.fillStyle = "#888"; x.font = "italic 15px Georgia, serif"; x.textAlign = "center";
        x.fillText("memorial.reagom.top   |   The memory of the just is blessed. Proverbs 10:7", W / 2, H - 28);
        return c;
      };
      const save = (blob, name) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      };
      const pngBlob = () => new Promise(r => drawSheet().toBlob(r, "image/png"));
      shareBtn.onclick = async () => {
        const blob = await pngBlob(), file = new File([blob], "Oyugi-memorial-contributions.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: "Memorial contributions", text: "Mikael & Magdalena Oyugi memorial: contributions as at " + today + ". Paid KSh " + num(paidTotal) + ", balance KSh " + num(balanceTotal) + "." }); }
          catch (e) { /* closed without sending */ }
        } else {
          save(blob, "Oyugi-memorial-contributions.png");
          alert("Your browser cannot send directly. The photo was downloaded. Open WhatsApp and attach it.");
        }
      };
      pngBtn.onclick = async () => save(await pngBlob(), "Oyugi-memorial-contributions.png");
      csvBtn.onclick = () => {
        const q = v => '"' + String(v).replace(/"/g, '""') + '"';
        const lines = [["No.", "Name", "Position", "Pledged (KSh)", "Paid (KSh)", "Balance (KSh)"].map(q).join(",")];
        gifts.data.forEach((g, i) => lines.push([i + 1, q(g.name), q(g.family_position || ""), g.pledge, g.amount, bal(g)].join(",")));
        lines.push(["", q("TOTALS"), "", pledgedTotal, paidTotal, balanceTotal].join(","));
        const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "Oyugi-memorial-contributions.csv";
        document.body.append(a); a.click(); a.remove();
      };
      textBtn.onclick = async () => {
        const lines = ["*Mikael & Magdalena Oyugi memorial: contributions*", "As at " + today, ""];
        gifts.data.forEach((g, i) => lines.push(`${i + 1}. ${g.name}${g.family_position ? " (" + g.family_position + ")" : ""}: paid ${num(g.amount)} of ${num(g.pledge)}` + (bal(g) ? `, balance ${num(bal(g))}` : " (cleared)")));
        lines.push("", `*Total paid: KSh ${num(paidTotal)}*`, `Pledged: KSh ${num(pledgedTotal)}`, `Balance: KSh ${num(balanceTotal)}`);
        const text = lines.join("\n");
        try { await navigator.clipboard.writeText(text); alert("Copied. Open WhatsApp and paste it."); }
        catch (e) { await ask("Copy this text", "Press and hold the text, choose Copy, then paste it in WhatsApp.", { long: true, value: text, max: 3000 }); }
      };
      share.append(shareBtn, pngBtn, textBtn);
      if (isTreasurer) share.append(csvBtn);
      $("fund").append(share);
    }

    if (gifts.data.length) {
      const wrap = el("div", "", "tablewrap"), t = el("table", "", "fundtable");
      const head = el("tr");
      for (const h of ["No.", "Name", "Position", "Pledged", "Paid", "Balance"].concat(isTreasurer ? [""] : [])) head.append(el("th", h));
      t.append(el("thead")); t.firstChild.append(head);
      const body = el("tbody");
      const rows = gifts.data.slice().sort((x, y) => new Date(x.created_at) - new Date(y.created_at));
      rows.forEach((g, i) => {
        const tr = el("tr");
        const owed = g.pledge - g.amount;
        tr.append(el("td", String(i + 1), "no"), el("td", g.name), el("td", g.family_position || ""), kshCell("td", g.pledge, "num"), kshCell("td", g.amount, "num"), owed > 0 ? kshCell("td", owed, "num owing") : el("td", "Cleared", "num cleared"));
        if (isTreasurer) {
          const td = el("td"), edit = el("button", "Edit"), del = el("button", "Delete");
          edit.onclick = () => openGift(g);
          del.onclick = async () => {
            if (!confirm(`Delete the record for ${g.name}?`)) return;
            const { data, error } = await db.from("contributions").delete().eq("id", g.id).select();
            if (error || !data.length) return alert("Could not delete.");
            load();
          };
          td.append(edit, del); tr.append(td);
        }
        body.append(tr);
      });
      const foot = el("tfoot"), tr = el("tr", "", "total");
      const th = el("th", "Totals"); th.colSpan = 3;
      tr.append(th, kshCell("th", pledgedTotal, "num"), kshCell("th", paidTotal, "num"), kshCell("th", balanceTotal, "num"));
      if (isTreasurer) tr.append(el("th", ""));
      foot.append(tr);
      t.append(body, foot); wrap.append(t);
      $("fund").append(wrap);
    }
  }

  function openGift(g) {
    gift = g;
    const f = $("giftForm");
    f.reset();
    if (g) { f.elements.name.value = g.name; f.elements.position.value = g.family_position || ""; f.elements.pledge.value = g.pledge; f.elements.amount.value = g.amount; }
    $("giftError").textContent = "";
    $("giftBox").showModal();
  }

  // Shows the pages of a PDF right inside the post (pdf.js is loaded only when a PDF is on the page)
  let pdfLib = null;
  const loadPdfLib = () => pdfLib || (pdfLib = new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib);
    const sc = document.createElement("script");
    sc.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    sc.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    sc.onerror = () => { pdfLib = null; reject(new Error("pdf.js did not load")); };
    document.head.append(sc);
  }));
  function pdfViewer(url) {
    const box = el("div", "", "pdfbox");
    const pages = el("div", "", "pdfpages");
    const status = el("p", "Loading the PDF...", "pdfstatus");
    const bar = el("div", "", "row");
    const open = el("a", "Open PDF in a new tab"); open.href = url; open.target = "_blank"; open.rel = "noopener";
    bar.append(open);
    box.append(status, pages, bar);
    const FIRST = 6;
    (async () => {
      try {
        const lib = await loadPdfLib();
        const doc = await lib.getDocument(url).promise;
        const draw = async n => {
          const page = await doc.getPage(n);
          const width = Math.max(box.clientWidth || 320, 280);
          const base = page.getViewport({ scale: 1 });
          // Draw at high detail (about 2x the screen) so the text stays sharp when the reader zooms in
          const target = Math.min(Math.max(width * (window.devicePixelRatio || 1) * 2, 1600), 2400);
          const vp = page.getViewport({ scale: target / base.width });
          const c = document.createElement("canvas");
          c.width = vp.width; c.height = vp.height; c.className = "pdfpage";
          await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
          pages.append(c);
        };
        const last = Math.min(doc.numPages, FIRST);
        for (let n = 1; n <= last; n++) await draw(n);
        status.remove();
        if (doc.numPages > last) {
          const more = el("button", `Show the other ${doc.numPages - last} pages`);
          more.onclick = async () => { more.disabled = true; more.textContent = "Loading..."; for (let n = last + 1; n <= doc.numPages; n++) await draw(n); more.remove(); };
          bar.prepend(more);
        }
      } catch (e) {
        status.textContent = "Could not show the PDF here. Use the link below to open it.";
      }
    })();
    return box;
  }

  function card(p) {
    const a = el("article");
    if (p.image_path && /\.(jpg|jpeg|png|gif|webp)$/.test(p.image_path)) {
      const img = el("img");
      img.src = photoUrl(p.image_path);
      img.alt = p.body || p.title || "Family photo";
      img.loading = "lazy";
      img.title = "Click to see it full size";
      img.onclick = () => window.open(img.src, "_blank", "noopener");
      a.append(img);
    } else if (p.image_path && /\.pdf$/i.test(p.image_path)) {
      a.append(pdfViewer(photoUrl(p.image_path)));
    } else if (p.image_path) {
      const link = el("a", `Open ${p.image_path.split(".").pop().toUpperCase()} file`);
      link.href = photoUrl(p.image_path);
      link.target = "_blank";
      link.rel = "noopener";
      a.append(link);
    }
    if (p.title) a.append(el("h3", p.title));
    if (p.body) a.append(el("p", p.body));
    if (!(section === "programme" && !(isFamily || isAdmin))) a.append(el("div", `Added by ${p.author_name} · ${p.language} · ${new Date(p.created_at).toLocaleDateString("en-GB")}`, "meta"));
    // Anyone in the family can correct a post; only its owner (or admin) can delete it
    const row = el("div", "", "row");
    const edit = el("button", "Edit");
    edit.onclick = () => openEditor(p);
    // Tributes are personal: only the writer or the admin may change them
    if (isAdmin || p.user_id === userId || (isFamily && p.section !== "tributes")) row.append(edit);
    if (p.user_id === userId || isAdmin) {
      const del = el("button", "Delete");
      del.onclick = () => remove(p);
      row.append(del);
    }
    a.append(row);
    return a;
  }

  // The programme as a table: No., Time, Item (with details), and the arrows/Edit/Delete for the family
  async function moveItem(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= progPosts.length) return;
    const arr = progPosts.slice();
    [arr[i], arr[j]] = [arr[j], arr[i]];
    const jobs = [];
    arr.forEach((p, k) => { if (p.sort_order !== (k + 1) * 10) jobs.push(db.from("posts").update({ sort_order: (k + 1) * 10 }).eq("id", p.id).select()); });
    const res = await Promise.all(jobs);
    if (res.some(r => r.error || !r.data.length)) alert("Could not change the order. Please try again.");
    load();
  }
  function progTable(items) {
    const canEdit = isFamily || isAdmin;
    const wrap = el("div", "", "tablewrap"), t = el("table", "", "progtable");
    const title = el("div", "", "progtitle");
    title.append(el("div", "In Loving Memory of", "pt1"), el("div", "Mikael & Magdalena Oyugi", "pt2"), el("div", "ORDER OF SERVICE", "pt3"), el("div", "Sunday, 27 December 2026 \u00b7 At the church, Marindi, Awendo", "pt4"));
    const head = el("tr");
    ["No.", "Time", "Programme item", "Details / person responsible"].concat(canEdit ? [""] : []).forEach(h => head.append(el("th", h)));
    const thead = el("thead"); thead.append(head);
    const body = el("tbody");
    items.forEach((p, i) => {
      const tr = el("tr");
      const info = el("td"), det = el("td");
      info.append(el("div", p.title || "", "pitem"));
      if (canEdit) info.append(el("div", `Added by ${p.author_name}`, "pmeta"));
      if (p.body) det.append(el("div", p.body, "pdet"));
      tr.append(el("td", String(i + 1), "no"), el("td", p.prog_time || "", "ptime"), info, det);
      if (canEdit) {
        const td = el("td", "", "acts");
        const up = el("button", "↑", "mv"), down = el("button", "↓", "mv");
        up.title = "Move up"; down.title = "Move down";
        up.disabled = i === 0; down.disabled = i === items.length - 1;
        up.onclick = () => moveItem(i, -1); down.onclick = () => moveItem(i, 1);
        const edit = el("button", "Edit"); edit.onclick = () => openEditor(p);
        td.append(up, down, edit);
        if (p.user_id === userId || isAdmin) { const del = el("button", "Delete"); del.onclick = () => remove(p); td.append(del); }
        tr.append(td);
      }
      body.append(tr);
    });
    t.append(thead, body); wrap.append(t);
    const box = el("div"); box.append(title, wrap);
    if (canEdit) { const more = el("button", "+ Add next item", "primary addnext"); more.onclick = () => openEditor(null); box.append(more); }
    return box;
  }

  async function remove(p) {
    if (!confirm("Are you sure you want to delete this? It cannot be undone.")) return;
    const { data, error } = await db.from("posts").delete().eq("id", p.id).select();
    if (error || !data.length) return alert("Could not delete.");
    if (p.image_path) await db.storage.from("photos").remove([p.image_path]);
    load();
  }

  function openEditor(p) {
    editing = p;
    const f = $("postForm");
    f.reset();
    const s = SECTIONS[section];
    $("formTitle").textContent = p ? "Edit" : s.add;
    $("titleLabel").textContent = s.title;
    $("bodyLabel").textContent = s.body;
    $("saveBtn").textContent = p ? "Save changes" : "Send";
    $("formError").textContent = "";
    $("codeRow").hidden = isFamily || isAdmin;
    f.author_name.value = p?.author_name ?? localStorage.getItem("name") ?? "";
    f.language.value = p?.language ?? "English";
    f.title.value = p?.title ?? "";
    f.body.value = p?.body ?? "";
    const isProg = section === "programme";
    $("timeRow").hidden = !isProg; $("langRow").hidden = isProg;
    f.prog_time.value = p?.prog_time ?? "";
    // When correcting someone else's post, keep their name and photo
    const others = !!p && p.user_id !== userId && !isAdmin;
    f.author_name.disabled = others;
    f.photo.closest("label").hidden = others;
    $("editor").showModal();
  }

  // Shrink photos on the phone to save data and storage space
  const OFFICE = "application/vnd.openxmlformats-officedocument.";
  const TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", heif: "image/heif", bmp: "image/bmp",
    pdf: "application/pdf", txt: "text/plain", doc: "application/msword", docx: OFFICE + "wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: OFFICE + "spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: OFFICE + "presentationml.presentation",
    mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", mp4: "video/mp4", "3gp": "video/3gpp" };

  // Pictures are made smaller; everything else is uploaded as it is
  async function prepare(file) {
    let ext = file.name.split(".").pop().toLowerCase();
    if (!TYPES[ext]) ext = Object.keys(TYPES).find(k => TYPES[k] === file.type);
    if (!ext) throw new Error("This kind of file is not allowed. Use a picture, PDF, document, audio or video.");
    // Small pictures go up untouched. Big ones are shrunk; if that fails, the original is used.
    if (file.size > 1.5 * 1024 * 1024 && TYPES[ext].startsWith("image/") && ext !== "gif") {
      try { return { blob: await shrink(file), ext: "jpg", type: "image/jpeg" }; } catch {}
    }
    if (file.size > 10 * 1024 * 1024) throw new Error("This file is too big. The limit is 10 MB.");
    // Read the whole file first: some phone files fail while being sent directly
    let data;
    try { data = await file.arrayBuffer(); }
    catch { throw new Error("Your phone could not read this file. Save a new copy of it, then choose the copy."); }
    return { blob: new Blob([data], { type: TYPES[ext] }), ext, type: TYPES[ext] };
  }

  async function shrink(file) {
    let pic;
    try {
      pic = await createImageBitmap(file);
    } catch {
      // Some phone pictures are slightly damaged; a normal image element still opens them
      const url = await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = () => no(r.error);
        r.readAsDataURL(file);
      });
      pic = await new Promise((ok, no) => {
        const img = new Image();
        img.onload = () => ok(img);
        img.onerror = () => no(new Error("photo"));
        img.src = url;
      });
    }
    const k = Math.min(1, 1600 / Math.max(pic.width, pic.height));
    const c = document.createElement("canvas");
    c.width = Math.round(pic.width * k);
    c.height = Math.round(pic.height * k);
    const g = c.getContext("2d");
    g.drawImage(pic, 0, 0, c.width, c.height);
    // Some phones silently draw nothing. Never upload that empty picture.
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let drawn = false;
    for (let i = 3; i < px.length; i += 4 * 97) if (px[i]) { drawn = true; break; }
    if (!drawn) throw new Error("empty picture");
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = "#fff";   // see-through PNG areas become white
    g.fillRect(0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("photo")), "image/jpeg", 0.8));
  }

  $("postForm").onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target, err = $("formError");
    const file = f.photo.files[0];
    const hasPhoto = file || editing?.image_path;
    err.textContent = "";
    if (!f.author_name.value.trim()) return err.textContent = "Please write your name.";
    if (section === "programme") { if (!hasPhoto && !f.title.value.trim()) return err.textContent = "Please write the programme item."; }
    else if (!hasPhoto && !f.body.value.trim()) return err.textContent = "Please write something or choose a file.";
    if (section === "gallery" && !hasPhoto) return err.textContent = "Please choose a photo or file.";
    $("saveBtn").disabled = true;
    let uploaded = null;
    try {
      if (!userId) {
        const { error } = await db.auth.signInAnonymously();
        if (error) throw new Error("Could not start. Please try again in a few minutes.");
        await whoAmI();
      }
      if (!isFamily && !isAdmin) {
        const { data, error } = await db.rpc("join_family", { code: f.code.value });
        if (error || !data) throw new Error("Wrong family code.");
        isFamily = true;
        $("codeRow").hidden = true;
      }
      const row = {
        author_name: f.author_name.value.trim(),
        language: f.language.value,
        title: f.title.value.trim() || null,
        body: f.body.value.trim() || null
      };
      if (section === "programme") {
        row.prog_time = f.prog_time.value.trim() || null;
        if (!editing) row.sort_order = (progPosts.reduce((m, p) => Math.max(m, p.sort_order || 0), 0)) + 10;
      }
      if (file) {
        const { blob, ext, type } = await prepare(file);
        // Files live in the post owner's folder, even when the admin edits
        uploaded = `${editing ? editing.user_id : userId}/${crypto.randomUUID()}.${ext}`;
        const { error } = await db.storage.from("photos").upload(uploaded, blob, { contentType: type });
        if (error) throw new Error("Upload failed: " + error.message);
        row.image_path = uploaded;
      }
      const res = editing
        ? await db.from("posts").update(row).eq("id", editing.id).select()
        : await db.from("posts").insert({ ...row, section }).select();
      if (res.error || !res.data.length) throw new Error("Could not save. Please try again.");
      if (uploaded && editing?.image_path) await db.storage.from("photos").remove([editing.image_path]);
      try { localStorage.setItem("name", row.author_name); } catch {}
      $("editor").close();
      load();
    } catch (e) {
      if (uploaded) await db.storage.from("photos").remove([uploaded]);
      err.textContent = e.message;
    } finally {
      $("saveBtn").disabled = false;
    }
  };

  $("addBtn").onclick = () => openEditor(null);
  $("familyBtn").onclick = async () => {
    const code = await ask("Family code", "Enter the code you were given by the family.");
    if (!code || !code.trim()) return;
    if (!userId) {
      const { error } = await db.auth.signInAnonymously();
      if (error) return alert("Could not start. Please try again in a few minutes.");
      await whoAmI();
    }
    const { data, error } = await db.rpc("join_family", { code });
    if (error || !data) return alert("Wrong family code.");
    isFamily = true;
    load();
  };
  $("cards").onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    section = b.dataset.go;
    load();
    scrollTo(0, 0);
  };
  const joinTreasurer = async () => {
    const code = await ask("Treasurer code", "Enter the treasurer code.");
    if (!code || !code.trim()) return;
    if (!userId) {
      const { error } = await db.auth.signInAnonymously();
      if (error) return alert("Could not start. Please try again in a few minutes.");
      await whoAmI();
    }
    const { data, error } = await db.rpc("join_treasurer", { code });
    if (error || !data) return alert("Wrong treasurer code.");
    await whoAmI();
    load();
  };
  $("roleCancel").onclick = () => $("roleBox").close();
  $("roleAdmin").onclick = () => { $("roleBox").close(); $("adminBox").showModal(); };
  $("roleTreasurer").onclick = () => { $("roleBox").close(); joinTreasurer(); };
  const adminEmail = async () => (await db.auth.getUser()).data.user?.email;
  $("accountBtn").onclick = async () => {
    $("accountForm").reset();
    $("accountError").textContent = "";
    $("who").textContent = "Signed in as " + await adminEmail();
    $("account").showModal();
  };
  $("accountCancel").onclick = () => $("account").close();
  $("accountForm").onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target, err = m => { $("accountError").textContent = m; };
    const email = f.email.value.trim().toLowerCase(), pass = f.pass.value, current = f.current.value;
    err("");
    if (!email && !pass) return err("Enter a new email or a new password.");
    if (email !== f.email2.value.trim().toLowerCase()) return err("The two emails are not the same.");
    if (pass !== f.pass2.value) return err("The two passwords are not the same.");
    if (pass && pass.length < 8) return err("Use at least 8 characters for the password.");
    const check = await db.auth.signInWithPassword({ email: await adminEmail(), password: current });
    if (check.error) return err("The current password is wrong.");
    const done = [];
    if (email) {
      const { data, error } = await db.rpc("admin_change_email", { new_email: email, current_password: current });
      if (error || data !== "ok") return err(error ? "Could not change the email: " + error.message : data);
      done.push("email");
    }
    if (pass) {
      const { error } = await db.auth.updateUser({ password: pass });
      if (error) return err((done.length ? "Email changed, but not the password: " : "Could not change the password: ") + error.message);
      done.push("password");
    }
    await db.auth.refreshSession();
    $("account").close();
    alert("Your " + done.join(" and ") + " changed.");
  };
  $("giftCancel").onclick = () => $("giftBox").close();
  $("fundCancel").onclick = () => $("fundBox").close();
  $("giftForm").onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target.elements;
    const row = { name: f.name.value.trim(), family_position: f.position.value.trim(), pledge: Number(f.pledge.value), amount: Number(f.amount.value) || 0 };
    const res = gift
      ? await db.from("contributions").update(row).eq("id", gift.id).select()
      : await db.from("contributions").insert(row).select();
    if (res.error || !res.data.length) return $("giftError").textContent = "Could not save. Please try again.";
    $("giftBox").close();
    load();
  };
  $("fundForm").onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target.elements;
    const row = { treasurer_name: f.treasurer_name.value.trim(), phone: f.phone.value.trim(), phone_name: f.phone_name.value.trim(), target: Number(f.target.value) || 0 };
    const res = await db.from("fund").update(row).eq("id", 1).select();
    if (res.error || !res.data.length) return $("fundError").textContent = "Could not save. Please try again.";
    $("fundBox").close();
    load();
  };
  $("cancelBtn").onclick = () => $("editor").close();
  $("adminCancel").onclick = () => $("adminBox").close();
  $("tabs").onclick = e => { if (e.target.dataset.s) { section = e.target.dataset.s; load(); } };
  $("adminBtn").onclick = async () => {
    if (!isAdmin && !isTreasurer) return $("roleBox").showModal();
    await db.auth.signOut();
    await whoAmI();
    load();
  };
  $("adminForm").onsubmit = async ev => {
    ev.preventDefault();
    const f = ev.target;
    const { error } = await db.auth.signInWithPassword({ email: f.email.value, password: f.password.value });
    if (error) return $("adminError").textContent = "Wrong email or password.";
    await whoAmI();
    f.reset();
    $("adminBox").close();
    load();
  };

  // Printable / shareable Programme (Order of Service)
  const drawProgramme = () => {
    // Same layout as the printed PDF: title block, then a table with a header row
    const W = 1000, S = 2, M = 50, tw = W - 2 * M, PAD = 14, LH = 30;
    const cols = [70, 170, 330, 330];                    // No., Time, Programme item, Details
    const xs = cols.reduce((arr, w, i) => (arr.push(i ? arr[i - 1] + cols[i - 1] : M), arr), []);
    const probe = document.createElement("canvas").getContext("2d");
    const wrap = (text, font, width) => {
      probe.font = font; const out = [];
      String(text).split("\n").forEach(par => {
        let line = "";
        par.split(" ").forEach(w => { const t = line ? line + " " + w : w; if (probe.measureText(t).width > width && line) { out.push(line); line = w; } else line = t; });
        out.push(line);
      });
      return out;
    };
    const F_ITEM = "700 24px Georgia, serif", F_DET = "21px Arial, sans-serif";
    const rows = progPosts.map((p, i) => {
      const item = wrap(p.title || "Item", F_ITEM, cols[2] - 2 * PAD), det = p.body ? wrap(p.body, F_DET, cols[3] - 2 * PAD) : [];
      return { n: String(i + 1), time: p.prog_time || "", item, det, h: Math.max(item.length, det.length, 1) * LH + 2 * PAD };
    });
    const HEADH = 56;
    const H = 300 + HEADH + rows.reduce((t, r) => t + r.h, 0) + 110;
    const c = document.createElement("canvas"); c.width = W * S; c.height = H * S;
    const x = c.getContext("2d"); x.scale(S, S); x.textBaseline = "alphabetic";
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
    x.fillStyle = "#0e0e12"; x.fillRect(0, 0, W, 10); x.fillStyle = "#c9a24b"; x.fillRect(0, 10, W, 4);
    x.textAlign = "center"; x.fillStyle = "#7a5c12"; x.font = "italic 26px Georgia, serif"; x.fillText("In Loving Memory of", W / 2, 80);
    x.fillStyle = "#0e0e12"; x.font = "700 44px Georgia, serif"; x.fillText("Mikael & Magdalena Oyugi", W / 2, 140);
    x.font = "700 26px Arial, sans-serif"; x.fillStyle = "#7a5c12"; x.fillText("ORDER OF SERVICE", W / 2, 195);
    x.font = "21px Arial, sans-serif"; x.fillStyle = "#444"; x.fillText("Sunday, 27 December 2026  ·  At the church, Marindi, Awendo", W / 2, 232);
    let y = 270;
    // header row
    x.fillStyle = "#0e0e12"; x.fillRect(M, y, tw, HEADH);
    x.textAlign = "left"; x.fillStyle = "#e8c872"; x.font = "700 18px Arial, sans-serif";
    ["NO.", "TIME", "PROGRAMME ITEM", "DETAILS / PERSON RESPONSIBLE"].forEach((h, i) => x.fillText(h, xs[i] + PAD, y + 35, cols[i] - 2 * PAD));
    y += HEADH;
    const top = y;
    rows.forEach((r, i) => {
      if (i % 2) { x.fillStyle = "#faf5e6"; x.fillRect(M, y, tw, r.h); }
      x.fillStyle = "#7a5c12"; x.font = "700 22px Arial, sans-serif"; x.fillText(r.n, xs[0] + PAD, y + PAD + 22);
      x.font = "700 20px Arial, sans-serif"; x.fillText(r.time, xs[1] + PAD, y + PAD + 22, cols[1] - 2 * PAD);
      x.fillStyle = "#0e0e12"; x.font = F_ITEM; r.item.forEach((l, k) => x.fillText(l, xs[2] + PAD, y + PAD + 22 + k * LH));
      x.fillStyle = "#333"; x.font = F_DET; r.det.forEach((l, k) => x.fillText(l, xs[3] + PAD, y + PAD + 22 + k * LH));
      y += r.h;
    });
    // grid lines in gold
    x.strokeStyle = "#c9a24b"; x.lineWidth = 1.5;
    x.strokeRect(M, 270, tw, y - 270);
    xs.slice(1).forEach(px => { x.beginPath(); x.moveTo(px, 270); x.lineTo(px, y); x.stroke(); });
    let yy = top; rows.forEach(r => { x.beginPath(); x.moveTo(M, yy); x.lineTo(M + tw, yy); x.stroke(); yy += r.h; });
    x.textAlign = "center"; x.fillStyle = "#888"; x.font = "italic 17px Georgia, serif";
    x.fillText("\"The memory of the just is blessed.\"  Proverbs 10:7", W / 2, H - 52);
    x.fillStyle = "#7a5c12"; x.font = "15px Arial, sans-serif"; x.fillText("memorial.reagom.top", W / 2, H - 28);
    return c;
  };
  const progBlob = () => new Promise(r => drawProgramme().toBlob(r, "image/png"));
  const progBtns = [["🖨 Print", async () => {
      document.body.classList.add("printing-prog");
      window.addEventListener("afterprint", () => document.body.classList.remove("printing-prog"), { once: true });
      window.print();
    }], ["⬇ Photo", async () => {
      const a = document.createElement("a"); a.href = URL.createObjectURL(await progBlob()); a.download = "Oyugi-memorial-programme.png";
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    }], ["📤 Share on WhatsApp", async () => {
      const blob = await progBlob(), file = new File([blob], "Oyugi-memorial-programme.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: "Memorial programme" }); } catch (e) {} }
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.append(a); a.click(); a.remove(); alert("The photo was downloaded. Open WhatsApp and attach it."); }
    }]];
  progBtns.forEach(([label, fn], i) => { const b = el("button", label, i === 2 ? "primary" : ""); b.onclick = fn; $("progTools").append(b); });

  // A short note under the countdown. Only the admin can change it.
  const showNotice = text => { const n = $("notice"); n.textContent = text || ""; n.hidden = !text; };
  const loadNotice = async () => {
    try {
      const { data, error } = await db.from("notice").select("message").eq("id", 1);
      if (!error && data && data[0]) showNotice(data[0].message);
    } catch (e) {}
  };
  $("noticeBtn").onclick = async () => {
    const now = $("notice").hidden ? "" : $("notice").textContent;
    const text = await ask("Note under the countdown", "Up to 200 letters. Leave it empty and press OK to remove the note.", { long: true, value: now, max: 200 });
    if (text === null) return;
    const { data, error } = await db.from("notice").update({ message: text.trim().slice(0, 200) }).eq("id", 1).select();
    if (error || !data || !data.length) return alert("Could not save the note. Make sure notice.sql was run in Supabase.");
    showNotice(text.trim().slice(0, 200));
  };
  // Admin only: a picture of the header with the countdown, to send to the group
  const drawCountdown = async () => {
    try { await Promise.all([document.fonts.load('60px "Great Vibes"'), document.fonts.load('700 50px "Playfair Display"')]); } catch (e) {}
    const W = 1000, S = 2, note = $("notice").hidden ? "" : $("notice").textContent;
    const probe = document.createElement("canvas").getContext("2d");
    const wrapText = (ctx, text, font, width) => {
      ctx.font = font; const out = []; let line = "";
      String(text).split(" ").forEach(w => { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > width && line) { out.push(line); line = w; } else line = t; });
      if (line) out.push(line); return out;
    };
    const noteLines = note ? wrapText(probe, note, "italic 30px Georgia, serif", 820) : [];
    const H = 800 + (noteLines.length ? noteLines.length * 42 + 50 : 0);
    const c = document.createElement("canvas"); c.width = W * S; c.height = H * S;
    const x = c.getContext("2d"); x.scale(S, S); x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.fillStyle = "#0e0e12"; x.fillRect(0, 0, W, H);
    x.strokeStyle = "#c9a24b"; x.lineWidth = 3; x.strokeRect(24, 24, W - 48, H - 48);
    x.strokeStyle = "rgba(201,162,75,.4)"; x.lineWidth = 1; x.strokeRect(36, 36, W - 72, H - 72);
    x.fillStyle = "#c9a24b"; x.font = '84px "Great Vibes", cursive'; x.fillText("In Loving Memory of", W / 2, 190);
    x.fillStyle = "#fff"; x.font = '700 62px "Playfair Display", Georgia, serif'; x.fillText("Mikael & Magdalena", W / 2, 290); x.fillText("Oyugi", W / 2, 365);
    x.fillStyle = "#ddd"; x.font = "28px Arial, sans-serif"; x.fillText("Family memorial  ·  27 December 2026", W / 2, 430);
    x.fillText("At the church, Marindi, Awendo", W / 2, 470);
    const left = new Date("2026-12-27T00:00:00+03:00").getTime() - Date.now();
    let y = 520;
    if (left > 0) {
      const v = [Math.floor(left / 86400000), Math.floor(left / 3600000) % 24, Math.floor(left / 60000) % 60], lab = ["DAYS", "HOURS", "MIN"];
      v.forEach((n, i) => {
        const bx = 100 + i * 290, bw = 250;
        x.fillStyle = "rgba(201,162,75,.12)"; x.beginPath(); x.roundRect(bx, y, bw, 190, 20); x.fill();
        x.strokeStyle = "#c9a24b"; x.lineWidth = 2; x.stroke();
        x.fillStyle = "#e8c872"; x.font = "700 100px Arial, sans-serif"; x.fillText(String(n).padStart(2, "0"), bx + bw / 2, y + 115);
        x.fillStyle = "#c9a24b"; x.font = "26px Arial, sans-serif"; x.fillText(lab[i], bx + bw / 2, y + 162);
      });
      y += 190;
    } else {
      x.fillStyle = "#e8c872"; x.font = "700 56px Georgia, serif"; x.fillText(left > -86400000 ? "Today we remember them" : "Forever in our hearts", W / 2, y + 90); y += 120;
    }
    if (noteLines.length) {
      x.fillStyle = "#f4ead0"; x.font = "italic 30px Georgia, serif"; y += 70;
      noteLines.forEach(l => { x.fillText(l, W / 2, y); y += 42; });
    }
    x.fillStyle = "#c9a24b"; x.font = "26px Arial, sans-serif"; x.fillText("memorial.reagom.top", W / 2, H - 66);
    return { canvas: c, days: Math.max(0, Math.floor(left / 86400000)) };
  };
  $("cdShareBtn").onclick = async () => {
    const { canvas, days } = await drawCountdown();
    const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
    const file = new File([blob], "Oyugi-memorial-countdown.png", { type: "image/png" });
    const text = (days ? days + " days to go. " : "") + "Mikael & Magdalena Oyugi family memorial, 27 December 2026. memorial.reagom.top";
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: "Memorial countdown", text }); } catch (e) {} }
    else {
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      alert("The picture was downloaded. Open WhatsApp and attach it.");
    }
  };

  // Visit counter: one small row per day, no names. Admin and treasurer visits are not counted.
  const trackVisit = async () => {
    if (isAdmin || isTreasurer) return;
    try {
      const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
      if (localStorage.getItem("visitDay") === day) return;
      const isNew = !localStorage.getItem("seenBefore");
      const { error } = await db.rpc("record_visit", { is_new: isNew });
      if (error) return;
      localStorage.setItem("visitDay", day); localStorage.setItem("seenBefore", "1");
    } catch (e) {}
  };
  const loadStats = async () => {
    const box = $("stats");
    try {
      const { data, error } = await db.rpc("visit_stats");
      if (error || !data) { box.hidden = true; return; }
      const looked = Math.max(Number(data.unique) - Number(data.joined), 0);
      box.replaceChildren();
      const top = el("p", "", "statline");
      [["Visited", data.unique], ["Joined as family", data.joined], ["Only looked", looked], ["Today", data.today]].forEach(([l, v]) => { const b = el("span", "", "stat"); b.append(el("b", String(v)), el("small", l)); top.append(b); });
      const fmt = d => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      const days = (data.days || []).map(x => fmt(x.day) + ": " + x.visits).join("  |  ");
      box.append(top, el("p", days ? "Daily visits: " + days : "No visits recorded yet.", "statdays"));
      box.hidden = false;
    } catch (e) { box.hidden = true; }
  };

  loadNotice();

  whoAmI().then(load).then(trackVisit);
})();

// Countdown to the memorial (27 Dec 2026, Nairobi time) and the map link
(function () {
  try {
    const a = document.getElementById("mapLink");
    if (a && window.CONFIG && CONFIG.MAPS_URL) a.href = CONFIG.MAPS_URL;
    const el = document.getElementById("countdown");
    if (!el) return;
    const day = new Date("2026-12-27T00:00:00+03:00").getTime();
    const box = (n, l) => `<span class="cd"><b>${String(n).padStart(2, "0")}</b><small>${l}</small></span>`;
    const tick = () => {
      const now = Date.now(), left = day - now;
      if (now >= day + 86400000) { el.textContent = "Forever in our hearts"; return; }
      if (left <= 0) { el.textContent = "Today we remember them"; return; }
      const d = Math.floor(left / 86400000), h = Math.floor(left / 3600000) % 24, m = Math.floor(left / 60000) % 60, sec = Math.floor(left / 1000) % 60;
      el.innerHTML = box(d, "days") + box(h, "hours") + box(m, "min") + box(sec, "sec");
      el.setAttribute("aria-label", `${d} days, ${h} hours, ${m} minutes to go`);
    };
    tick(); setInterval(tick, 1000);
  } catch (e) {}
})();

// Phone Back button closes an open box instead of leaving the site
(function () {
  let depth = 0;
  const byBack = new Set();
  const show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    show.call(this);
    history.pushState({ dlg: 1 }, ""); depth++;
  };
  document.addEventListener("close", e => {
    if (!(e.target instanceof HTMLDialogElement)) return;
    if (byBack.delete(e.target)) return;
    if (document.querySelector("dialog[open]") || depth <= 0) return;
    const n = depth; depth = 0; history.go(-n);
  }, true);
  window.addEventListener("popstate", () => {
    const d = document.querySelector("dialog[open]");
    if (d) { byBack.add(d); depth = Math.max(0, depth - 1); d.close(); }
    else depth = 0;
  });
})();

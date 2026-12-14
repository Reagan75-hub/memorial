(() => {
  const $ = id => document.getElementById(id);
  const SECTIONS = {
    home:     { intro: "Stories about their life: where they were born, their work, their faith, what they taught us.", add: "Add a story", title: "Title (optional)", body: "The story" },
    programme: { intro: "Order of service, 27 December 2026.", add: "Add the order of service", title: "Heading, e.g. Order of Service", body: "Times and activities, one per line" },
    gallery:  { intro: "Family photos, old and new. Please say who is in the photo and the year, if you know.", add: "Add a photo", title: "Year or occasion (optional)", body: "Who is in the photo?" },
    family:   { intro: "Children, grandchildren and great-grandchildren. Add your household.", add: "Add family members", title: "Household, e.g. Family of ...", body: "Names and how they are related" },
    tributes: { intro: "Your messages and memories of Mikael and Magdalena.", add: "Add a tribute", title: "Title (optional)", body: "Your message" }
  };
  let section = "home", editing = null, userId = null, isAdmin = false, isFamily = false, loadNo = 0;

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
    isAdmin = isFamily = false;
    if (userId) {
      isAdmin = (await db.rpc("is_admin")).data === true;
      isFamily = (await db.rpc("is_family")).data === true;
    }
    $("adminBtn").textContent = isAdmin ? "Sign out (admin)" : "Admin sign in";
    $("accountBtn").hidden = !isAdmin;
  }

  async function load() {
    const mine = ++loadNo;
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
    const { data, error } = await db.from("posts").select("*").eq("section", section).order("created_at", { ascending: section === "programme" });
    if (mine !== loadNo) return;   // another tab was opened meanwhile
    if (error) return say("Could not load posts. Check your internet and refresh.");
    say(data.length ? "" : isFamily || isAdmin ? "Nothing here yet. Be the first to add." : "Nothing here yet.");
    $("list").replaceChildren(...data.map(card));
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
    } else if (p.image_path) {
      const link = el("a", `Open ${p.image_path.split(".").pop().toUpperCase()} file`);
      link.href = photoUrl(p.image_path);
      link.target = "_blank";
      link.rel = "noopener";
      a.append(link);
    }
    if (p.title) a.append(el("h3", p.title));
    if (p.body) a.append(el("p", p.body));
    a.append(el("div", `Added by ${p.author_name} · ${p.language} · ${new Date(p.created_at).toLocaleDateString("en-GB")}`, "meta"));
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
    if (!hasPhoto && !f.body.value.trim()) return err.textContent = "Please write something or choose a file.";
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
    const code = prompt("Enter the family code");
    if (!code) return;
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
  $("cancelBtn").onclick = () => $("editor").close();
  $("adminCancel").onclick = () => $("adminBox").close();
  $("tabs").onclick = e => { if (e.target.dataset.s) { section = e.target.dataset.s; load(); } };
  $("adminBtn").onclick = async () => {
    if (!isAdmin) return $("adminBox").showModal();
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

  whoAmI().then(load);
})();


    async function logoutTeacherPortal() {
      stopLivePolling();
      try {
        if (teacherData && teacherData.password) {
          await apiPost({ action: "teacher_logout", password: teacherData.password });
        }
      } catch (_) {}
      sessionStorage.removeItem(STORAGE_KEY_TEACHER);
      teacherData = { password: "", classes: [], catalog: {}, sessions: [], results: [], liveParticipants: [] };
      const passInp = document.getElementById("tPassInput");
      if (passInp) passInp.value = "";
      const toastEl = document.getElementById("tToast");
      if (toastEl) { toastEl.textContent = ""; toastEl.classList.add("hidden"); }
      document.getElementById("tDashboard").classList.add("hidden");
      document.getElementById("tLoginCard").classList.remove("hidden");
      loadPublicInit(true);
    }

    async function cleanupStaleLiveMonitor() {
      if (!teacherData || !teacherData.password) return;
      if (!confirm("Bersihkan baris peserta dari sesi yang sudah tidak AKTIF pada rekap Live Monitor?")) return;
      try {
        const res = await apiPost({
          action: "teacher_cleanup_live",
          password: teacherData.password
        });
        if (!res.ok) {
          alert(res.error || "Gagal membersihkan data live.");
          return;
        }
        teacherData.liveParticipants = res.liveParticipants || [];
        teacherData.server_now_ms = res.server_now_ms || Date.now();
        teacherData.server_time_str = res.server_time_str || "";
        renderLiveMonitorTable();
        showTToast(`Pembersihan selesai (${res.removed_count || 0} baris sesi non-aktif dihapus).`);
      } catch (err) {
        alert("Gangguan koneksi: " + err.message);
      }
    }

    /* ========================================================================
       PORTAL GURU / PENGAWAS (MULTI-KELAS CHECKLIST & KONTROL PESERTA LIVE)
       ======================================================================== */
    let livePollInterval = null;
    let activeTeacherTab = "live";

    function openTeacherPortal() {
      showOnlyScreen("teacherPortal", "teacher");
      const saved = sessionStorage.getItem(STORAGE_KEY_TEACHER);
      if (saved) {
        document.getElementById("tPassInput").value = saved;
        doTeacherLogin();
      }
    }

    function closeTeacherPortal() {
      stopLivePolling();
      loadPublicInit(true);
    }

    function switchTeacherTab(tabName) {
      activeTeacherTab = tabName;
      const map = {
        live: ["tTabLive", "tabBtnLive"],
        sessions: ["tTabSessions", "tabBtnSessions"],
        bank: ["tTabBank", "tabBtnBank"],
        saved_bank: ["tTabSavedBank", "tabBtnSavedBank"],
        results: ["tTabResults", "tabBtnResults"]
      };
      Object.keys(map).forEach(k => {
        const [panelId, btnId] = map[k];
        const pEl = document.getElementById(panelId);
        const bEl = document.getElementById(btnId);
        if (pEl) pEl.classList.toggle("hidden", k !== tabName);
        if (bEl) bEl.classList.toggle("active", k === tabName);
      });

      if (tabName === "live") {
        fetchLiveParticipants(false);
        startLivePolling();
      } else {
        stopLivePolling();
      }

      if (tabName === "saved_bank") {
        populateSavedBankFilters();
        loadSavedQuestionsFromDb();
      }
    }

    function startLivePolling() {
      stopLivePolling();
      const chk = document.getElementById("chkLiveAuto");
      if (!chk || !chk.checked || !teacherData.password) return;
      livePollInterval = setInterval(() => {
        if (activeTeacherTab === "live" && teacherData.password && !document.hidden) {
          fetchLiveParticipants(false);
        }
      }, 10000);
    }

    function stopLivePolling() {
      if (livePollInterval) {
        clearInterval(livePollInterval);
        livePollInterval = null;
      }
    }

    function toggleLiveAutoRefresh() {
      const chk = document.getElementById("chkLiveAuto");
      const pill = document.getElementById("liveAutoPill");
      const txt = document.getElementById("liveAutoText");
      if (chk && chk.checked) {
        pill.classList.remove("paused");
        txt.textContent = "Live • Auto-refresh 10 dtk";
        startLivePolling();
      } else {
        pill.classList.add("paused");
        txt.textContent = "Auto-refresh Dijeda";
        stopLivePolling();
      }
    }

    async function doTeacherLogin() {
      const pass = document.getElementById("tPassInput").value;
      const err = document.getElementById("tLoginErr");
      err.classList.add("hidden");
      if (!pass) {
        err.textContent = "Masukkan password guru.";
        err.classList.remove("hidden");
        return;
      }

      const btn = document.getElementById("btnTLogin");
      btn.disabled = true;
      btn.textContent = "Memeriksa...";
      try {
        const res = await apiPost({ action: "teacher_login", password: pass });
        if (!res.ok) {
          err.textContent = res.error || "Password salah.";
          err.classList.remove("hidden");
          return;
        }
        sessionStorage.setItem(STORAGE_KEY_TEACHER, pass);
        teacherData = Object.assign({ password: pass }, res);
        if (res.predicates) activePredicateThresholds = Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS, res.predicates);
        document.getElementById("tLoginCard").classList.add("hidden");
        document.getElementById("tDashboard").classList.remove("hidden");
        renderTeacherUI();
        switchTeacherTab(activeTeacherTab);
      } catch (e) {
        err.textContent = "Gagal terhubung: " + e.message;
        err.classList.remove("hidden");
      } finally {
        btn.disabled = false;
        btn.textContent = "Masuk Panel Guru";
      }
    }

    async function syncTeacherPanel() {
      const btn = document.getElementById("btnTSync");
      btn.disabled = true;
      btn.textContent = "Menyinkronkan...";
      try {
        const res = await apiPost({ action: "teacher_refresh", password: teacherData.password });
        if (res.ok) {
          teacherData = Object.assign({ password: teacherData.password }, res);
          renderTeacherUI();
          showTToast("Data soal, sesi, status peserta, dan nilai terbaru berhasil disinkronkan.");
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "↻ Sinkron Semua";
      }
    }

    async function fetchLiveParticipants(manualClick) {
      if (!teacherData.password) return;
      const btn = document.getElementById("btnRefreshLive");
      if (manualClick && btn) {
        btn.disabled = true;
        btn.textContent = "Memuat...";
      }
      try {
        const res = await apiPost({ action: "teacher_live_status", password: teacherData.password });
        if (res.ok) {
          teacherData.liveParticipants = res.liveParticipants || [];
          teacherData.server_now_ms = res.server_now_ms || Date.now();
          teacherData.server_time_str = res.server_time_str || "";
          renderLiveMonitorTable();
        }
      } finally {
        if (manualClick && btn) {
          btn.disabled = false;
          btn.textContent = "↻ Refresh Live";
        }
      }
    }

    function renderTeacherUI() {
      const classes = teacherData.classes || [];

      // Render Checklist Multi-Kelas (Visual Cards dengan jumlah siswa)
      const checkGrid = document.getElementById("tKelasChecklistGrid");
      const countsMap = teacherData.studentCountsByClass || {};
      if (classes.length === 0) {
        checkGrid.innerHTML = `<div style="font-size:12px; color:#6b7280;">Belum ada data kelas di tab Data_Siswa.</div>`;
      } else {
        checkGrid.innerHTML = classes.map(k => {
          const displayLabel = /^kelas\s/i.test(k) ? k : `Kelas ${k}`;
          const stCount = countsMap[k];
          const subLabel = typeof stCount === "number" ? `${stCount} siswa` : "Siap dipilih";
          return `
            <label class="class-check-item" id="lbl_cls_${esc(k)}">
              <input type="checkbox" name="tCheckKelas" value="${esc(k)}" onchange="updateSelectedClassesCount()" />
              <span class="custom-check-box" aria-hidden="true">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
              </span>
              <span class="class-check-meta">
                <span class="class-check-name">${esc(displayLabel)}</span>
                <span class="class-check-sub">${esc(subLabel)}</span>
              </span>
            </label>
          `;
        }).join("");
      }
      updateSelectedClassesCount();

      // Filter Rekap Nilai
      document.getElementById("tFilterKelas").innerHTML = `<option value="">Semua Kelas</option>` +
        classes.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join("");

      const mapelKeys = Object.keys(teacherData.catalog || {});
      document.getElementById("tSelMapel").innerHTML = mapelKeys.map(m => {
        const item = teacherData.catalog[m];
        return `<option value="${esc(m)}">${esc(item.label)} (${esc(m)})</option>`;
      }).join("");
      document.getElementById("tFilterMapel").innerHTML = `<option value="">Semua Mapel</option>` +
        mapelKeys.map(m => `<option value="${esc(m)}">${esc(teacherData.catalog[m].label)}</option>`).join("");

      const sesSelKelas = document.getElementById("sesFilterKelas");
      if (sesSelKelas) {
        const prevSesK = sesSelKelas.value;
        sesSelKelas.innerHTML = `<option value="">Semua Kelas</option>` +
          classes.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join("");
        if (classes.includes(prevSesK)) sesSelKelas.value = prevSesK;
      }
      onTeacherMapelChange();
      populateImportMapelSelect();
      renderTSessions();
      renderTResults();
      renderLiveMonitorTable();
    }

    function setAllClassCheckboxes(checked) {
      document.querySelectorAll('input[name="tCheckKelas"]').forEach(cb => {
        cb.checked = checked;
      });
      updateSelectedClassesCount();
    }

    function getSelectedClassesList() {
      return Array.from(document.querySelectorAll('input[name="tCheckKelas"]:checked')).map(cb => cb.value);
    }

    function updateSelectedClassesCount() {
      const boxes = document.querySelectorAll('input[name="tCheckKelas"]');
      let count = 0;
      boxes.forEach(cb => {
        if (cb.checked) count++;
        const lbl = cb.closest(".class-check-item");
        if (lbl) lbl.classList.toggle("checked", cb.checked);
      });
      document.getElementById("tSelectedClassCount").textContent = count;
      const btn = document.getElementById("btnTCreate");
      if (btn && !btn.disabled) {
        btn.textContent = count > 1
          ? `Aktifkan Sesi (${count} Kelas Sekaligus)`
          : "Aktifkan Sesi Ujian";
      }
    }

    function onTeacherMapelChange() {
      const m = document.getElementById("tSelMapel").value;
      const info = (teacherData.catalog || {})[m];
      const sel = document.getElementById("tSelPaket");
      if (!info || !info.paketList || info.paketList.length === 0) {
        sel.innerHTML = `<option value="">Belum ada paket soal</option>`;
        return;
      }
      sel.innerHTML = info.paketList.map(k => `<option value="${esc(k)}">${esc(k)} (${info.countByPaket[k] || 0} soal)</option>`).join("");
    }

    async function createNewSession() {
      const selectedClasses = getSelectedClassesList();
      const mapel = document.getElementById("tSelMapel").value;
      const kodePaket = document.getElementById("tSelPaket").value;
      const durasi = document.getElementById("tInpDurasi").value;
      const pin = document.getElementById("tInpPin").value.trim();
      const modeNilai = selectedSessionScoringMode;

      if (selectedClasses.length === 0) {
        alert("Centang minimal 1 kelas terlebih dahulu.");
        return;
      }
      if (!mapel || !kodePaket) {
        alert("Pilih Mata Pelajaran dan Kode Paket soal terlebih dahulu.");
        return;
      }

      const btn = document.getElementById("btnTCreate");
      btn.disabled = true;
      btn.textContent = `Mengaktifkan (${selectedClasses.length} kelas)...`;
      try {
        const res = await apiPost({
          action: "teacher_create_session",
          password: teacherData.password,
          classes: selectedClasses,
          mapel,
          kode_paket: kodePaket,
          durasi_menit: durasi,
          pin,
          mode_nilai: modeNilai,
          mode_acak: selectedSessionShuffleMode
        });
        if (!res.ok) {
          alert(res.error || "Gagal membuat sesi.");
          return;
        }
        teacherData = Object.assign({ password: teacherData.password }, res);
        document.getElementById("tInpPin").value = "";
        setAllClassCheckboxes(false);
        renderTSessions();
        renderLiveMonitorTable();

        if (res.createdSessions && res.createdSessions.length > 0) {
          const first = res.createdSessions[0];
          const kelasNames = res.createdSessions.map(x => x.kelas).join(", ");
          showTToast(
            `Berhasil mengaktifkan ${res.createdSessions.length} sesi untuk Kelas [${kelasNames}] — ${first.mapel_label} (${first.kode_paket}). Token Masuk: ${first.pin}`
          );
        }
      } finally {
        btn.disabled = false;
        updateSelectedClassesCount();
      }
    }

    async function toggleTSession(idSesi, status) {
      const res = await apiPost({
        action: "teacher_toggle_session",
        password: teacherData.password,
        id_sesi: idSesi,
        status
      });
      if (res.ok) {
        teacherData = Object.assign({ password: teacherData.password }, res);
        renderTSessions();
        renderLiveMonitorTable();
      }
    }

    async function closeAllActiveSessions() {
      const activeCount = (teacherData.sessions || []).filter(s => s.status === "AKTIF").length;
      if (activeCount === 0) return;
      if (!confirm(`Yakin ingin menutup semua (${activeCount}) sesi ujian yang sedang AKTIF?`)) return;

      const btn = document.getElementById("btnCloseAllActive");
      btn.disabled = true;
      btn.textContent = "Menutup...";
      try {
        const res = await apiPost({
          action: "teacher_close_all_active",
          password: teacherData.password
        });
        if (res.ok) {
          teacherData = Object.assign({ password: teacherData.password }, res);
          renderTSessions();
          renderLiveMonitorTable();
          showTToast(`Seluruh (${activeCount}) sesi aktif telah ditutup.`);
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "Tutup Semua Sesi Aktif";
      }
    }

    function renderTSessions() {
      const rawList = teacherData.sessions || [];
      const activeList = rawList.filter(s => s.status === "AKTIF");
      document.getElementById("badgeActiveSessions").textContent = activeList.length;

      const fk = document.getElementById("sesFilterKelas") ? document.getElementById("sesFilterKelas").value : "";
      const fs = document.getElementById("sesFilterStatus") ? document.getElementById("sesFilterStatus").value : "";
      const fq = document.getElementById("sesSearchQuery") ? (document.getElementById("sesSearchQuery").value || "").trim().toLowerCase() : "";

      const list = rawList.filter(s => {
        if (fk && s.kelas !== fk) return false;
        if (fs && s.status !== fs) return false;
        if (fq) {
          const hay = [s.id_sesi, s.kelas, s.mapel_label, s.kode_paket, s.pin].join(" ").toLowerCase();
          if (!hay.includes(fq)) return false;
        }
        return true;
      });
      document.getElementById("tCountSesi").textContent = list.length;

      const btnCloseAll = document.getElementById("btnCloseAllActive");
      if (btnCloseAll) {
        btnCloseAll.classList.toggle("hidden", activeList.length === 0);
      }

      const tbody = document.getElementById("tBodySesi");
      if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:#6b7280;">Belum ada sesi ujian.</td></tr>`;
        return;
      }
      tbody.innerHTML = list.map(s => {
        const active = s.status === "AKTIF";
        const modeBadge = s.mode_nilai === "MUTLAK"
          ? `<span class="st-badge alert">Mutlak</span>`
          : `<span class="st-badge working">Proporsional</span>`;
        const btn = active
          ? `<button class="btn-token-refresh" style="background:#dc3545;" onclick="toggleTSession('${esc(s.id_sesi)}','SELESAI')">Tutup</button>`
          : `<button class="btn-token-refresh" style="background:#198754;" onclick="toggleTSession('${esc(s.id_sesi)}','AKTIF')">Aktifkan</button>`;
        return `
          <tr>
            <td>${esc(s.id_sesi)}</td>
            <td><strong>${esc(s.kelas)}</strong></td>
            <td>${esc(s.mapel_label)}</td>
            <td>${esc(s.kode_paket)}</td>
            <td>${s.durasi_menit} mnt</td>
            <td><strong>${esc(s.pin)}</strong></td>
            <td><span class="st-badge idle">${esc(formatShuffleLabelShort(s.mode_acak))}</span></td>
            <td>${modeBadge}</td>
            <td>${active ? '<span style="color:#166534;font-weight:700;">AKTIF</span>' : '<span style="color:#6b7280;">SELESAI</span>'}</td>
            <td>${btn}</td>
          </tr>
        `;
      }).join("");
    }


    async function allowStudentContinue(liveIdx) {
      const allLive = teacherData.liveParticipants || [];
      const p = allLive[liveIdx];
      if (!p) return;
      if (!confirm(`Izinkan ${p.nama} (${p.kelas}) melanjutkan ujian dan mereset catatan pelanggarannya?`)) return;

      try {
        const res = await apiPost({
          action: "teacher_allow_continue",
          password: teacherData.password,
          id_sesi: p.id_sesi,
          kelas: p.kelas,
          nisn: p.nisn,
          nama: p.nama,
          mapel: p.mapel,
          kode_paket: p.kode_paket
        });
        if (!res.ok) {
          alert(res.error || "Gagal mengizinkan lanjut.");
          return;
        }
        teacherData.liveParticipants = res.liveParticipants || [];
        teacherData.server_now_ms = res.server_now_ms || Date.now();
        teacherData.server_time_str = res.server_time_str || "";
        renderLiveMonitorTable();
        showTToast(`Peserta ${p.nama} (${p.kelas}) diizinkan login kembali untuk melanjutkan ujian.`);
      } catch (err) {
        alert("Gangguan koneksi: " + err.message);
      }
    }

    function isParticipantNeedsAttention(p, serverNowMs) {
      if (p.status !== "MENGERJAKAN") return { needed: false, reason: "" };
      const total = p.total_questions || 1;
      const pct = (p.answered_count / total) * 100;
      const lowTimeLowProgress = p.remaining_sec > 0 && p.remaining_sec <= 600 && pct < 50;
      const staleSignal = p.updated_at_ms > 0 && (serverNowMs - p.updated_at_ms) > 120000;

      if (lowTimeLowProgress) return { needed: true, reason: "Waktu Menipis" };
      if (staleSignal) return { needed: true, reason: "Sinyal Terhenti >2m" };
      return { needed: false, reason: "" };
    }

    function renderLiveMonitorTable() {
      const allLive = teacherData.liveParticipants || [];
      const serverNowMs = teacherData.server_now_ms || Date.now();
      document.getElementById("liveLastUpdated").textContent =
        "Update: " + (teacherData.server_time_str || formatNowTimeOnly());

      // Populate filter kelas dari daftar kelas yang ada di liveParticipants
      const selKelas = document.getElementById("liveFilterKelas");
      const prevKelas = selKelas.value;
      const uniqueClasses = Array.from(new Set(allLive.map(p => p.kelas))).sort();
      selKelas.innerHTML = `<option value="">Semua Kelas Aktif (${uniqueClasses.length} kelas)</option>` +
        uniqueClasses.map(k => `<option value="${esc(k)}">Kelas ${esc(k)}</option>`).join("");
      if (uniqueClasses.includes(prevKelas)) selKelas.value = prevKelas;

      const filterKelas = selKelas.value;
      const filterStatus = document.getElementById("liveFilterStatus").value;
      const queryNama = (document.getElementById("liveSearchNama").value || "").trim().toLowerCase();

      // Hitung KPI berdasarkan filter kelas
      const byClass = filterKelas ? allLive.filter(p => p.kelas === filterKelas) : allLive;
      const workingCount = byClass.filter(p => p.status === "MENGERJAKAN").length;
      const notStartedCount = byClass.filter(p => p.status === "BELUM_MASUK").length;
      const doneCount = byClass.filter(p => p.status === "SELESAI").length;

      document.getElementById("kpiTotal").textContent = byClass.length;
      document.getElementById("kpiWorking").textContent = workingCount;
      document.getElementById("kpiNotStarted").textContent = notStartedCount;
      document.getElementById("kpiDone").textContent = doneCount;
      document.getElementById("badgeLiveWorking").textContent = workingCount;

      // Filter baris tabel
      const filtered = byClass.filter(p => {
        if (queryNama && !p.nama.toLowerCase().includes(queryNama)) return false;
        if (filterStatus === "ATTENTION") {
          return isParticipantNeedsAttention(p, serverNowMs).needed;
        }
        if (filterStatus && p.status !== filterStatus) return false;
        return true;
      });

      const tbody = document.getElementById("tBodyLive");
      if (allLive.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:#6b7280; padding:20px;">Belum ada sesi ujian yang berstatus AKTIF. Silakan buka sesi terlebih dahulu di tab <strong>Buka &amp; Kelola Sesi</strong>.</td></tr>`;
        return;
      }
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:#6b7280; padding:18px;">Tidak ada peserta yang sesuai dengan filter.</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered.map(p => {
        const realLiveIdx = allLive.indexOf(p);
        const total = p.total_questions || 0;
        const pct = total > 0 ? Math.min(100, Math.round((p.answered_count / total) * 100)) : 0;
        const attn = isParticipantNeedsAttention(p, serverNowMs);

        let statusBadge = `<span class="st-badge idle">Belum Masuk</span>`;
        if (p.status === "MENGERJAKAN") {
          statusBadge = `<span class="st-badge working">Mengerjakan</span>`;
          if (attn.needed) {
            statusBadge += ` <span class="st-badge alert">${esc(attn.reason)}</span>`;
          }
        } else if (p.status === "SELESAI") {
          statusBadge = `<span class="st-badge done">Selesai</span>`;
        }

        let fillClass = "progress-fill";
        if (p.status === "SELESAI") fillClass += " done";
        else if (attn.needed) fillClass += " warn";

        const posisiText = p.status === "MENGERJAKAN"
          ? `No. ${p.current_no}`
          : (p.status === "SELESAI" ? "Selesai" : "-");

        const sisaWaktuText = p.status === "SELESAI"
          ? "00:00"
          : formatSecondsShort(p.remaining_sec);

        return `
          <tr class="${attn.needed ? "row-attention" : ""}">
            <td><strong>${esc(p.kelas)}</strong></td>
            <td><strong>${esc(p.nama)}</strong></td>
            <td>${esc(p.mapel_label)} (${esc(p.kode_paket)})</td>
            <td>${statusBadge}</td>
            <td>
              <div style="display:flex; align-items:center; gap:8px;">
                <div class="progress-track">
                  <div class="${fillClass}" style="width:${pct}%"></div>
                </div>
                <span style="font-weight:700; font-size:12px;">${p.answered_count}/${total}</span>
                <span style="color:#64748b; font-size:11px;">(${pct}%)</span>
              </div>
            </td>
            <td>${posisiText}</td>
            <td style="font-variant-numeric:tabular-nums; font-weight:600; ${p.status === "MENGERJAKAN" && p.remaining_sec <= 300 ? "color:#dc2626;" : ""}">
              ${sisaWaktuText}
            </td>
            <td style="color:#64748b; font-size:11.5px;">${esc(p.updated_str || "-")}</td>
            <td>${p.violations > 0 ? `<span style="color:#dc2626; font-weight:700;">${p.violations}x</span>` : "0"}</td>
            <td>${(p.violations > 0 || attn.needed)
              ? `<button type="button" class="btn-allow-continue" onclick="allowStudentContinue(${realLiveIdx})">Izinkan Lanjut</button>`
              : `<span style="color:#94a3b8; font-size:11px;">-</span>`}</td>
          </tr>
        `;
      }).join("");
    }

    function renderTResults() {
      const fk = document.getElementById("tFilterKelas").value;
      const fm = document.getElementById("tFilterMapel").value;
      const allResults = teacherData.results || [];
      document.getElementById("badgeTotalResults").textContent = allResults.length;

      const filtered = allResults.filter(r => (!fk || r.kelas === fk) && (!fm || r.mapel === fm));
      document.getElementById("tCountHasil").textContent = filtered.length;
      const tbody = document.getElementById("tBodyHasil");
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color:#6b7280;">Belum ada nilai masuk.</td></tr>`;
        return;
      }
      tbody.innerHTML = filtered.map(r => `
        <tr>
          <td>${esc(r.waktu_submit)}</td>
          <td><strong>${esc(r.kelas)}</strong></td>
          <td>${esc(r.nama)}</td>
          <td>${esc(r.mapel_label)}</td>
          <td>${esc(r.kode_paket)}</td>
          <td><span class="st-badge working">Ke-${esc(r.percobaan_ke || 1)}</span></td>
          <td>${r.benar} / ${r.salah}</td>
          <td><strong style="color:#0d6efd;">${r.skor}</strong></td>
          <td>${renderPredicateBadgeHtml(r.skor)}</td>
          <td>${r.pelanggaran > 0 ? `<span style="color:#dc2626;font-weight:700;">${r.pelanggaran}x</span>` : "0"}</td>
          <td><button type="button" class="btn-mini-link" style="color:#0d6efd; border-color:#93c5fd;" onclick="grantStudentRetake(${allResults.indexOf(r)})">↻ Tes Ulang</button></td>
        </tr>
      `).join("");
    }



    async function grantBatchRetakeByFilter() {
      const fk = document.getElementById("tFilterKelas").value;
      const fm = document.getElementById("tFilterMapel").value;
      if (!fk || !fm) {
        alert("Pilih dulu filter Kelas dan Mapel di Rekap Nilai sebelum memberi Tes Ulang massal.");
        return;
      }
      const mapelLabel = (teacherData.catalog && teacherData.catalog[fm] && teacherData.catalog[fm].label) || fm;
      if (!confirm(`Izinkan Tes Ulang massal untuk semua siswa di Kelas ${fk} — ${mapelLabel}?\nRiwayat nilai percobaan sebelumnya tetap tersimpan di Hasil_Ujian.`)) return;

      try {
        const res = await apiPost({
          action: "teacher_grant_retake_batch",
          password: teacherData.password,
          kelas: fk,
          mapel: fm
        });
        if (!res.ok) {
          alert(res.error || "Gagal memberikan izin tes ulang massal.");
          return;
        }
        teacherData = Object.assign({ password: teacherData.password }, res);
        renderTeacherUI();
        const cnt = (res.retakeBatchSummary && res.retakeBatchSummary.granted_count) || 0;
        showTToast(`Izin Tes Ulang massal diberikan untuk ${cnt} peserta Kelas ${fk} — ${mapelLabel}.`);
      } catch (err) {
        alert("Gangguan koneksi: " + err.message);
      }
    }

    async function grantStudentRetake(resultIdx) {
      const allResults = teacherData.results || [];
      const r = allResults[resultIdx];
      if (!r) return;
      const nextAtt = (Number(r.percobaan_ke) || 1) + 1;
      if (!confirm(`Izinkan ${r.nama} (${r.kelas}) mengikuti Tes Ulang (Test ke-${nextAtt}) untuk ${r.mapel_label} (${r.kode_paket})?\nNilai percobaan sebelumnya tetap tersimpan di Hasil_Ujian.`)) return;
      try {
        const res = await apiPost({
          action: "teacher_grant_retake",
          password: teacherData.password,
          kelas: r.kelas,
          nisn: r.nisn,
          nama: r.nama,
          mapel: r.mapel,
          kode_paket: r.kode_paket
        });
        if (!res.ok) {
          alert(res.error || "Gagal memberikan izin tes ulang.");
          return;
        }
        teacherData = Object.assign({ password: teacherData.password }, res);
        renderTeacherUI();
        const att = (res.retakeSummary && res.retakeSummary.percobaan_ke) || nextAtt;
        showTToast(`Izin Tes Ulang (Test ke-${att}) diberikan untuk ${r.nama} (${r.kelas}).`);
      } catch (err) {
        alert("Gangguan koneksi: " + err.message);
      }
    }

    function exportResultsCsv() {
      const fk = document.getElementById("tFilterKelas").value;
      const fm = document.getElementById("tFilterMapel").value;
      const rows = (teacherData.results || []).filter(r => (!fk || r.kelas === fk) && (!fm || r.mapel === fm));
      if (rows.length === 0) {
        alert("Tidak ada data nilai untuk diunduh.");
        return;
      }
      const header = ["Waktu_Submit", "Kelas", "NISN", "Nama_Siswa", "Mapel", "Kode_Paket", "Benar", "Salah", "Skor", "Predikat", "Pelanggaran"];
      const csvLines = [header.join(",")].concat(rows.map(r => [
        `"${String(r.waktu_submit).replace(/"/g, '""')}"`,
        `"${String(r.kelas).replace(/"/g, '""')}"`,
        `"${String(r.nisn || "").replace(/"/g, '""')}"`,
        `"${String(r.nama).replace(/"/g, '""')}"`,
        `"${String(r.mapel_label).replace(/"/g, '""')}"`,
        `"${String(r.kode_paket).replace(/"/g, '""')}"`,
        r.benar,
        r.salah,
        r.skor,
        `"${getPredicateInfo(r.skor).label}"`,
        r.pelanggaran
      ].join(",")));

      const blob = new Blob(["\uFEFF" + csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Rekap_Simulasi_TKA${fk ? "_" + fk : ""}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }

    function showTToast(msg) {
      const box = document.getElementById("tToast");
      box.textContent = msg;
      box.classList.remove("hidden");
    }

    function formatSecondsShort(sec) {
      const s = Math.max(0, Math.floor(Number(sec) || 0));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    }

    function formatNowTimeOnly() {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
    }


    /* ========================================================================
       MODE PENILAIAN SESI & VISUAL QUESTION BUILDER (100% DARI WEB)
       ======================================================================== */
    let selectedSessionScoringMode = "PROPORSIONAL";
    let draftQuestions = [];
    let draftGroupCounter = 0;

    // State untuk Visual Question Builder
    let builderStructure = "TUNGGAL"; // "TUNGGAL" | "GRUP"
    let builderGroupStimulusText = "";
    let builderGroupStimulusImg = "";
    let builderSubQuestions = [];

    let docxExtractedImages = {};
    let docxImgCounter = 0;

    function selectSessionScoringMode(mode) {
      selectedSessionScoringMode = mode === "MUTLAK" ? "MUTLAK" : "PROPORSIONAL";
      document.getElementById("cardModeProporsional").classList.toggle("active", selectedSessionScoringMode === "PROPORSIONAL");
      document.getElementById("cardModeMutlak").classList.toggle("active", selectedSessionScoringMode === "MUTLAK");
    }

    function createEmptyBuilderSubQ() {
      return {
        tipe_soal: "PG", // "PG" | "MCMA" | "KATEGORI"
        pertanyaan: "",
        gambar_soal: "",
        opsi_a: "",
        opsi_b: "",
        opsi_c: "",
        opsi_d: "",
        gambar_a: "",
        gambar_b: "",
        gambar_c: "",
        gambar_d: "",
        kunci_pg: "",
        kunci_mcma: [],
        cat_preset: "Benar|Salah",
        cat_label1: "Benar",
        cat_label2: "Salah",
        kunci_cat: { A: "", B: "", C: "", D: "" },
        bobot: 1
      };
    }

    window.addEventListener("DOMContentLoaded", () => {
      if (builderSubQuestions.length === 0) {
        builderSubQuestions = [createEmptyBuilderSubQ()];
        renderBuilderSubQuestions();
      }
    });

    function setBuilderStructure(structMode) {
      builderStructure = structMode === "GRUP" ? "GRUP" : "TUNGGAL";
      document.getElementById("cardStructTunggal").classList.toggle("active", builderStructure === "TUNGGAL");
      document.getElementById("cardStructGrup").classList.toggle("active", builderStructure === "GRUP");
      document.getElementById("builderSharedStimulusBox").classList.toggle("hidden", builderStructure !== "GRUP");
      document.getElementById("btnAddSubQuestionInGroup").classList.toggle("hidden", builderStructure !== "GRUP");

      if (builderStructure === "TUNGGAL" && builderSubQuestions.length > 1) {
        builderSubQuestions = [builderSubQuestions[0]];
      }
      renderBuilderSubQuestions();
    }

    async function handleGroupImageUpload(inputEl) {
      const file = inputEl.files && inputEl.files[0];
      if (!file) return;
      const badge = document.getElementById("grpImgSizeBadge");
      if (badge) {
        badge.textContent = "Mengompres...";
        badge.classList.remove("hidden");
      }
      const reader = new FileReader();
      reader.onload = async e => {
        builderGroupStimulusImg = await compressDataUrlImage(e.target.result, 1280, 0.85);
        document.getElementById("grpImgPreview").src = builderGroupStimulusImg;
        document.getElementById("grpImgPreviewWrap").classList.remove("hidden");
        document.getElementById("btnClearGrpImg").classList.remove("hidden");
        if (badge) badge.textContent = "Terkompresi • " + formatDataUrlKb(builderGroupStimulusImg);
      };
      reader.readAsDataURL(file);
    }

    function clearGroupImage() {
      builderGroupStimulusImg = "";
      document.getElementById("grpStimulusFile").value = "";
      document.getElementById("grpImgPreviewWrap").classList.add("hidden");
      document.getElementById("btnClearGrpImg").classList.add("hidden");
      const badge = document.getElementById("grpImgSizeBadge");
      if (badge) badge.classList.add("hidden");
    }

    function addSubQuestionCard() {
      builderSubQuestions.push(createEmptyBuilderSubQ());
      renderBuilderSubQuestions();
    }

    function removeSubQuestionCard(idx) {
      if (builderSubQuestions.length <= 1) return;
      builderSubQuestions.splice(idx, 1);
      renderBuilderSubQuestions();
    }

    function setSubQuestionType(idx, newType) {
      const sq = builderSubQuestions[idx];
      if (!sq) return;
      sq.tipe_soal = newType;
      renderBuilderSubQuestions();
    }

    function updateSubQField(idx, field, val) {
      if (!builderSubQuestions[idx]) return;
      builderSubQuestions[idx][field] = val;
    }

    function toggleSubQPgKey(idx, letter) {
      const sq = builderSubQuestions[idx];
      if (!sq) return;
      sq.kunci_pg = letter;
      renderBuilderSubQuestions();
    }

    function toggleSubQMcmaKey(idx, letter) {
      const sq = builderSubQuestions[idx];
      if (!sq) return;
      const pos = sq.kunci_mcma.indexOf(letter);
      if (pos !== -1) sq.kunci_mcma.splice(pos, 1);
      else sq.kunci_mcma.push(letter);
      sq.kunci_mcma = ["A", "B", "C", "D"].filter(l => sq.kunci_mcma.includes(l));
      renderBuilderSubQuestions();
    }

    function changeSubQCatPreset(idx, presetVal) {
      const sq = builderSubQuestions[idx];
      if (!sq) return;
      sq.cat_preset = presetVal;
      if (presetVal !== "CUSTOM") {
        const parts = presetVal.split("|");
        sq.cat_label1 = parts[0] || "Benar";
        sq.cat_label2 = parts[1] || "Salah";
        // Reset pilihan baris agar selaras dengan label baru
        sq.kunci_cat = { A: "", B: "", C: "", D: "" };
      }
      renderBuilderSubQuestions();
    }

    function updateSubQCustomCatLabel(idx, which, val) {
      const sq = builderSubQuestions[idx];
      if (!sq) return;
      if (which === 1) sq.cat_label1 = val;
      else sq.cat_label2 = val;
      sq.kunci_cat = { A: "", B: "", C: "", D: "" };
      renderBuilderSubQuestions();
    }

    function setSubQCatRowChoice(idx, rowLetter, chosenLabel) {
      const sq = builderSubQuestions[idx];
      if (!sq) return;
      sq.kunci_cat[rowLetter] = chosenLabel;
      renderBuilderSubQuestions();
    }

    function uploadSubQImage(idx, fieldName) {
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = "image/*";
      picker.onchange = () => {
        const file = picker.files && picker.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async e => {
          builderSubQuestions[idx][fieldName] = await compressDataUrlImage(e.target.result, 1280, 0.85);
          renderBuilderSubQuestions();
        };
        reader.readAsDataURL(file);
      };
      picker.click();
    }

    function clearSubQImage(idx, fieldName) {
      if (!builderSubQuestions[idx]) return;
      builderSubQuestions[idx][fieldName] = "";
      renderBuilderSubQuestions();
    }

    function renderBuilderSubQuestions() {
      const container = document.getElementById("builderSubQuestionsList");
      if (!container) return;

      container.innerHTML = builderSubQuestions.map((sq, idx) => {
        const isGroup = builderStructure === "GRUP";
        const headerTitle = isGroup
          ? `Pertanyaan #${idx + 1} dalam Grup Ini`
          : `Detail Pertanyaan & Kunci Jawaban`;

        const removeBtn = (isGroup && builderSubQuestions.length > 1)
          ? `<button type="button" class="btn-mini-link" style="color:#dc2626; border-color:#fecaca;" onclick="removeSubQuestionCard(${idx})">Hapus Pertanyaan #${idx + 1}</button>`
          : "";

        // Gambar khusus nomor soal (untuk Soal Tunggal)
        const singleImgSection = !isGroup
          ? `<div style="margin-bottom:12px;">
               ${sq.gambar_soal
                 ? `<div class="preview-img-strip">
                      <img src="${esc(sq.gambar_soal)}" alt="Gambar Soal" />
                      <div style="display:flex; flex-direction:column; gap:6px;">
                        <span style="font-size:11.5px; color:#334155; font-weight:600;">Gambar Soal (${formatDataUrlKb(sq.gambar_soal)})</span>
                        <div style="display:flex; gap:6px;">
                          <button type="button" class="btn-mini-link" onclick="uploadSubQImage(${idx}, 'gambar_soal')">Ganti Gambar</button>
                          <button type="button" class="btn-mini-link" style="color:#dc2626;" onclick="clearSubQImage(${idx}, 'gambar_soal')">Hapus</button>
                        </div>
                      </div>
                    </div>`
                 : `<button type="button" class="btn-mini-link" onclick="uploadSubQImage(${idx}, 'gambar_soal')">+ Tambah Gambar Soal (Opsional)</button>`
               }
             </div>`
          : "";

        // Selector Bentuk Jawaban (3 Tombol Visual)
        const typeCardsHtml = `
          <div style="margin-bottom:12px;">
            <label class="t-field-label">Bentuk Jawaban (Tampilan Kunci Otomatis Menyesuaikan)</label>
            <div class="shape-selector-grid">
              <div class="mode-choice-card ${sq.tipe_soal === "PG" ? "active" : ""}" style="padding:10px 12px;" onclick="setSubQuestionType(${idx}, 'PG')">
                <div class="mode-choice-title" style="font-size:12.5px;">Pilihan Ganda (PG)</div>
                <div class="mode-choice-desc" style="font-size:11px;">Memilih 1 jawaban paling tepat</div>
              </div>
              <div class="mode-choice-card ${sq.tipe_soal === "MCMA" ? "active" : ""}" style="padding:10px 12px;" onclick="setSubQuestionType(${idx}, 'MCMA')">
                <div class="mode-choice-title" style="font-size:12.5px;">PG Kompleks (MCMA)</div>
                <div class="mode-choice-desc" style="font-size:11px;">Centang &gt;1 jawaban benar</div>
              </div>
              <div class="mode-choice-card ${sq.tipe_soal === "KATEGORI" ? "active" : ""}" style="padding:10px 12px;" onclick="setSubQuestionType(${idx}, 'KATEGORI')">
                <div class="mode-choice-title" style="font-size:12.5px;">PG Kompleks Kategori</div>
                <div class="mode-choice-desc" style="font-size:11px;">Benar/Salah atau Sesuai/Tidak per baris</div>
              </div>
            </div>
          </div>
        `;

        // Area Input Opsi & Kunci sesuai Bentuk Jawaban
        let answerBuilderHtml = "";

        if (sq.tipe_soal === "PG") {
          const letters = ["A", "B", "C", "D"];
          answerBuilderHtml = `
            <div style="font-size:11.5px; color:#1d4ed8; font-weight:600; margin-bottom:8px;">
              Klik salah satu huruf (A / B / C / D) untuk menandai 1 kunci jawaban:
            </div>
            <div class="preview-opts-grid">
              ${letters.map(l => {
                const fText = "opsi_" + l.toLowerCase();
                const fImg = "gambar_" + l.toLowerCase();
                const isKey = sq.kunci_pg === l;
                const imgMini = sq[fImg]
                  ? `<img src="${esc(sq[fImg])}" style="height:26px; border-radius:4px; border:1px solid #cbd5e1;" title="Gambar Opsi ${l}" />`
                  : "";
                return `
                  <div class="preview-opt-item ${isKey ? "is-key" : ""}">
                    <button type="button" class="key-pill-radio" onclick="toggleSubQPgKey(${idx}, '${l}')">${l}</button>
                    <input type="text" class="preview-opt-input" value="${esc(sq[fText])}" placeholder="Isi pilihan ${l}..." oninput="updateSubQField(${idx}, '${fText}', this.value)" />
                    ${imgMini}
                    <button type="button" class="btn-mini-link" style="padding:3px 7px; font-size:10.5px;" title="Sisipkan gambar pada opsi ${l}" onclick="uploadSubQImage(${idx}, '${fImg}')">Img</button>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        } else if (sq.tipe_soal === "MCMA") {
          const letters = ["A", "B", "C", "D"];
          const selectedSummary = sq.kunci_mcma.length > 0 ? sq.kunci_mcma.join(", ") : "Belum dipilih";
          answerBuilderHtml = `
            <div style="font-size:11.5px; color:#1d4ed8; font-weight:600; margin-bottom:8px;">
              Centang lebih dari satu huruf (A / B / C / D) untuk semua jawaban yang benar • Terpilih: <strong>${esc(selectedSummary)}</strong>
            </div>
            <div class="preview-opts-grid">
              ${letters.map(l => {
                const fText = "opsi_" + l.toLowerCase();
                const fImg = "gambar_" + l.toLowerCase();
                const isKey = sq.kunci_mcma.includes(l);
                const imgMini = sq[fImg]
                  ? `<img src="${esc(sq[fImg])}" style="height:26px; border-radius:4px; border:1px solid #cbd5e1;" />`
                  : "";
                return `
                  <div class="preview-opt-item ${isKey ? "is-key" : ""}">
                    <button type="button" class="key-pill-radio" onclick="toggleSubQMcmaKey(${idx}, '${l}')">${isKey ? "✓" : l}</button>
                    <input type="text" class="preview-opt-input" value="${esc(sq[fText])}" placeholder="Isi pernyataan/opsi ${l}..." oninput="updateSubQField(${idx}, '${fText}', this.value)" />
                    ${imgMini}
                    <button type="button" class="btn-mini-link" style="padding:3px 7px; font-size:10.5px;" onclick="uploadSubQImage(${idx}, '${fImg}')">Img</button>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        } else {
          // KATEGORI (Benar/Salah, Sesuai/Tidak Sesuai, Custom)
          const l1 = sq.cat_label1 || "Benar";
          const l2 = sq.cat_label2 || "Salah";
          const customInputs = sq.cat_preset === "CUSTOM"
            ? `<div class="grid-2" style="margin-top:8px;">
                 <input type="text" class="t-input" style="padding:7px 10px;" value="${esc(l1)}" placeholder="Label Kolom 1 (misal Setuju)" onchange="updateSubQCustomCatLabel(${idx}, 1, this.value)" />
                 <input type="text" class="t-input" style="padding:7px 10px;" value="${esc(l2)}" placeholder="Label Kolom 2 (misal Tidak Setuju)" onchange="updateSubQCustomCatLabel(${idx}, 2, this.value)" />
               </div>`
            : "";

          const letters = ["A", "B", "C", "D"];
          answerBuilderHtml = `
            <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; margin-bottom:10px;">
              <label class="t-field-label" style="margin-bottom:5px;">Pasangan Label Penilaian Kategori</label>
              <select class="t-select" style="padding:8px 11px;" onchange="changeSubQCatPreset(${idx}, this.value)">
                <option value="Benar|Salah" ${sq.cat_preset === "Benar|Salah" ? "selected" : ""}>Benar | Salah</option>
                <option value="Sesuai|Tidak Sesuai" ${sq.cat_preset === "Sesuai|Tidak Sesuai" ? "selected" : ""}>Sesuai | Tidak Sesuai</option>
                <option value="Setuju|Tidak Setuju" ${sq.cat_preset === "Setuju|Tidak Setuju" ? "selected" : ""}>Setuju | Tidak Setuju</option>
                <option value="Ya|Tidak" ${sq.cat_preset === "Ya|Tidak" ? "selected" : ""}>Ya | Tidak</option>
                <option value="CUSTOM" ${sq.cat_preset === "CUSTOM" ? "selected" : ""}>Custom (Tulis Label Sendiri)...</option>
              </select>
              ${customInputs}
            </div>

            <div style="font-size:11.5px; color:#1d4ed8; font-weight:600; margin-bottom:8px;">
              Isi 1 sampai 4 pernyataan di bawah ini (baris B, C, D boleh dikosongkan jika hanya 1 pernyataan), lalu klik kunci tiap baris:
            </div>

            <div style="display:flex; flex-direction:column; gap:8px;">
              ${letters.map(l => {
                const fText = "opsi_" + l.toLowerCase();
                const chosen = sq.kunci_cat[l] || "";
                const is1 = chosen === l1;
                const is2 = chosen === l2;
                return `
                  <div class="preview-opt-item ${chosen ? "is-key" : ""}" style="justify-content:space-between;">
                    <span style="font-weight:800; font-size:12px; color:#334155; width:20px;">${l}.</span>
                    <input type="text" class="preview-opt-input" value="${esc(sq[fText])}" placeholder="Tulis pernyataan ${l}${l !== "A" ? " (opsional)" : ""}..." oninput="updateSubQField(${idx}, '${fText}', this.value)" />
                    <div class="cat-toggle-pair">
                      <button type="button" class="cat-toggle-btn ${is1 ? "selected-1" : ""}" onclick="setSubQCatRowChoice(${idx}, '${l}', '${esc(l1)}')">${esc(l1)}</button>
                      <button type="button" class="cat-toggle-btn ${is2 ? "selected-2" : ""}" onclick="setSubQCatRowChoice(${idx}, '${l}', '${esc(l2)}')">${esc(l2)}</button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        }

        return `
          <div class="builder-subq-card">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
              <strong style="font-size:13.5px; color:#0f172a;">${headerTitle}</strong>
              <div style="display:flex; align-items:center; gap:8px;">
                <label style="font-size:11.5px; font-weight:600; color:#475569;">Bobot:</label>
                <input type="number" value="${sq.bobot}" min="1" max="100" class="t-input" style="width:68px; padding:5px 8px; font-size:12px;" onchange="updateSubQField(${idx}, 'bobot', Math.max(1, Number(this.value)||1))" />
                ${removeBtn}
              </div>
            </div>

            ${typeCardsHtml}

            <div style="margin-bottom:10px;">
              <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px; margin-bottom:5px;">
                <label class="t-field-label" style="margin:0;">Teks Pertanyaan</label>
                <div class="math-toolbar-row" style="margin:0;">
                  <span style="font-size:10.5px; color:#64748b;">Sisipkan simbol:</span>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '1/2')">Pecahan 1/2</button>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '1 3/4')">Campuran 1 3/4</button>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '^2')">Kuadrat ^2</button>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '^3')">Kubik ^3</button>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '√(144)')">Akar √</button>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '×')">×</button>
                  <button type="button" class="math-chip-btn" onclick="insertMathSnippet(${idx}, '÷')">÷</button>
                  <span style="color:#cbd5e1;">|</span>
                  <button type="button" class="fmt-chip-btn" style="font-weight:800;" title="Cetak Tebal (Bold)" onclick="wrapSubQFormat(${idx}, '**', '**')">B</button>
                  <button type="button" class="fmt-chip-btn" style="font-style:italic;" title="Cetak Miring (Italic)" onclick="wrapSubQFormat(${idx}, '*', '*')">I</button>
                  <button type="button" class="fmt-chip-btn" style="text-decoration:underline;" title="Garis Bawah (Underline)" onclick="wrapSubQFormat(${idx}, '__', '__')">U</button>
                  <button type="button" class="fmt-chip-btn" title="Tambah Paragraf Baru" onclick="wrapSubQFormat(${idx}, '\n\n', '')">+ Paragraf</button>
                </div>
              </div>
              <textarea id="subQTextarea_${idx}" class="preview-q-textarea" placeholder="Ketik pertanyaan soal di sini... (Contoh: Hasil dari 1 1/2 + 3/4 adalah ... atau Luas persegi 5^2 cm2)" oninput="onSubQQuestionInput(${idx}, this.value)">${esc(sq.pertanyaan)}</textarea>
              <div id="subQMathPreview_${idx}" class="math-live-preview ${hasMathNotation(sq.pertanyaan) ? "" : "hidden"}">
                <div style="font-size:10.5px; font-weight:700; color:#1d4ed8; margin-bottom:2px;">Pratinjau Tampilan Matematika di Layar Siswa:</div>
                <div id="subQMathPreviewBody_${idx}">${renderMathHtml(sq.pertanyaan)}</div>
              </div>
            </div>

            ${singleImgSection}
            ${answerBuilderHtml}
          </div>
        `;
      }).join("");
    }

    function commitBuilderToDraft() {
      const isGroup = builderStructure === "GRUP";
      const sharedText = isGroup ? (document.getElementById("grpStimulusText").value || "").trim() : "";
      const sharedImg = isGroup ? builderGroupStimulusImg : "";

      if (isGroup && !sharedText && !sharedImg) {
        alert("Untuk Soal Grup, isi Teks Wacana atau unggah Gambar Stimulus Bersama terlebih dahulu.");
        return;
      }

      let groupToken = "";
      if (isGroup) {
        draftGroupCounter++;
        groupToken = "DRAFT_GRUP_" + draftGroupCounter;
      }

      const convertedItems = [];
      for (let i = 0; i < builderSubQuestions.length; i++) {
        const sq = builderSubQuestions[i];
        const labelIdx = isGroup ? `Pertanyaan #${i + 1}` : "Soal";

        if (!sq.pertanyaan.trim() && !sq.gambar_soal && !sharedImg) {
          alert(`${labelIdx}: Teks pertanyaan masih kosong.`);
          return;
        }

        let finalKunci = "";
        let finalCatLabel = "";

        if (sq.tipe_soal === "PG") {
          const filledPg = ["A", "B", "C", "D"].filter(k => sq["opsi_" + k.toLowerCase()].trim() !== "" || sq["gambar_" + k.toLowerCase()]);
          if (filledPg.length < 2) {
            alert(`${labelIdx}: Isi minimal 2 pilihan jawaban (misal A dan B).`);
            return;
          }
          if (!sq.kunci_pg) {
            alert(`${labelIdx}: Klik salah satu huruf (${filledPg.join("/")}) untuk menentukan kunci jawaban.`);
            return;
          }
          if (!filledPg.includes(sq.kunci_pg)) {
            alert(`${labelIdx}: Pilihan ${sq.kunci_pg} masih kosong, pilih kunci dari opsi yang sudah diisi.`);
            return;
          }
          finalKunci = sq.kunci_pg;
        } else if (sq.tipe_soal === "MCMA") {
          const filledMcma = ["A", "B", "C", "D"].filter(k => sq["opsi_" + k.toLowerCase()].trim() !== "" || sq["gambar_" + k.toLowerCase()]);
          if (filledMcma.length < 2) {
            alert(`${labelIdx}: Isi minimal 2 opsi untuk soal MCMA.`);
            return;
          }
          if (sq.kunci_mcma.length === 0) {
            alert(`${labelIdx}: Centang minimal satu huruf (${filledMcma.join("/")}) sebagai kunci jawaban MCMA.`);
            return;
          }
          const emptyKey = sq.kunci_mcma.find(k => !filledMcma.includes(k));
          if (emptyKey) {
            alert(`${labelIdx}: Opsi ${emptyKey} yang dicentang masih kosong.`);
            return;
          }
          finalKunci = sq.kunci_mcma.join(", ");
        } else if (sq.tipe_soal === "KATEGORI") {
          const l1 = (sq.cat_label1 || "Benar").trim();
          const l2 = (sq.cat_label2 || "Salah").trim();
          if (!l1 || !l2) {
            alert(`${labelIdx}: Kedua label kategori wajib diisi.`);
            return;
          }
          finalCatLabel = `${l1}|${l2}`;

          const filledRows = ["A", "B", "C", "D"].filter(k => sq["opsi_" + k.toLowerCase()].trim() !== "");
          if (filledRows.length < 1) {
            alert(`${labelIdx}: Isi minimal 1 pernyataan untuk soal kategori.`);
            return;
          }
          for (const k of filledRows) {
            if (!sq.kunci_cat[k]) {
              alert(`${labelIdx}: Pilih kunci (${l1} atau ${l2}) untuk Pernyataan ${k}.`);
              return;
            }
          }
          finalKunci = filledRows.map(k => `${k}=${sq.kunci_cat[k]}`).join(", ");
        }

        convertedItems.push({
          pertanyaan: sq.pertanyaan.trim(),
          gambar_soal: isGroup ? sharedImg : sq.gambar_soal,
          opsi_a: sq.opsi_a.trim(),
          opsi_b: sq.opsi_b.trim(),
          opsi_c: sq.opsi_c.trim(),
          opsi_d: sq.opsi_d.trim(),
          kunci: finalKunci,
          bobot: sq.bobot || 1,
          gambar_a: sq.gambar_a || "",
          gambar_b: sq.gambar_b || "",
          gambar_c: sq.gambar_c || "",
          gambar_d: sq.gambar_d || "",
          tipe_soal: sq.tipe_soal,
          label_kategori: finalCatLabel,
          id_grup: groupToken,
          teks_stimulus: sharedText
        });
      }

      draftQuestions = draftQuestions.concat(convertedItems);

      // Reset builder ke keadaan awal bersih
      if (isGroup) {
        document.getElementById("grpStimulusText").value = "";
        clearGroupImage();
      }
      builderSubQuestions = [createEmptyBuilderSubQ()];
      renderBuilderSubQuestions();
      renderDraftCards();

      document.getElementById("impPreviewSection").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function populateImportMapelSelect(preferredMapel) {
      const sel = document.getElementById("impSelMapel");
      if (!sel) return;
      const prev = preferredMapel || sel.value;
      const mapelKeys = Object.keys(teacherData.catalog || {});

      if (mapelKeys.length === 0) {
        sel.innerHTML = `<option value="">Belum ada Mapel (Klik + Buat Mapel Baru)</option>`;
      } else {
        sel.innerHTML = mapelKeys.map(m => {
          const item = teacherData.catalog[m];
          return `<option value="${esc(m)}">${esc(item.label)}</option>`;
        }).join("");
        if (prev && teacherData.catalog[prev]) {
          sel.value = prev;
        }
      }
      onImportMapelChange();
    }

    function onImportMapelChange() {
      const mapel = document.getElementById("impSelMapel").value;
      const info = (teacherData.catalog || {})[mapel];
      const chipsDiv = document.getElementById("impPaketChips");
      const inpPaket = document.getElementById("impKodePaket");

      if (!info) {
        chipsDiv.innerHTML = "";
        updateImportTargetBanner();
        return;
      }

      const list = info.paketList || [];
      const nextNum = list.length + 1;
      const suggestedNew = "TO-" + nextNum;

      let chipsHtml = list.map(kode => {
        const cnt = (info.countByPaket || {})[kode] || 0;
        return `<button type="button" class="paket-chip" onclick="selectPaketChip('${esc(kode)}')">${esc(kode)} (${cnt} soal)</button>`;
      }).join("");

      chipsHtml += `<button type="button" class="paket-chip" style="border-style:dashed;" onclick="selectPaketChip('${esc(suggestedNew)}')">+ Paket Baru (${esc(suggestedNew)})</button>`;
      chipsDiv.innerHTML = chipsHtml;

      if (!inpPaket.value.trim()) {
        inpPaket.value = list.length > 0 ? list[list.length - 1] : "TO-1";
      }
      updateImportTargetBanner();
    }

    function selectPaketChip(kode) {
      document.getElementById("impKodePaket").value = kode;
      updateImportTargetBanner();
    }

    function updateImportTargetBanner() {
      const mapel = document.getElementById("impSelMapel").value;
      const kode = (document.getElementById("impKodePaket").value || "").trim();
      const banner = document.getElementById("impTargetBanner");
      const info = (teacherData.catalog || {})[mapel];

      document.querySelectorAll("#impPaketChips .paket-chip").forEach(btn => {
        btn.classList.toggle("active", kode && btn.textContent.indexOf(kode) === 0);
      });

      if (!mapel || !info) {
        banner.innerHTML = `<div style="color:#b45309;">Silakan pilih atau buat Mata Pelajaran terlebih dahulu.</div>`;
        renderDraftCards();
        return;
      }

      const existingCount = (info.countByPaket || {})[kode] || 0;
      const maxNo = (info.maxNoByPaket || {})[kode] || existingCount;
      const nextNo = maxNo + 1;

      if (!kode) {
        banner.innerHTML = `<div>Mapel: <strong>${esc(info.label)}</strong> • <span style="color:#b45309;">Isi Kode Paket terlebih dahulu (misal TO-1)</span></div>`;
      } else if (existingCount > 0) {
        banner.innerHTML = `
          <div>
            Tujuan Simpan: <strong>${esc(info.label)}</strong> • Paket <strong>${esc(kode)}</strong>
            <div style="font-size:11.5px; color:#1e40af; margin-top:3px;">
              Sudah tersimpan <strong>${existingCount} soal</strong> di paket ini &rarr; soal baru otomatis melanjutkan mulai <strong>No. ${nextNo}</strong>.
            </div>
          </div>
        `;
      } else {
        banner.innerHTML = `
          <div>
            Tujuan Simpan: <strong>${esc(info.label)}</strong> • Paket <strong>${esc(kode)}</strong> (Paket Baru)
            <div style="font-size:11.5px; color:#15803d; margin-top:3px;">
              Akan tersimpan otomatis pada mapel <strong>${esc(info.label)}</strong> mulai <strong>No. 1</strong>.
            </div>
          </div>
        `;
      }

      renderDraftCards();
      if (currentImportSubmode === "saved" && teacherData.password) {
        loadSavedQuestionsFromDb();
      }
    }

    function toggleNewSubjectDrawer(forceState) {
      const drawer = document.getElementById("newSubjectDrawer");
      const shouldShow = typeof forceState === "boolean" ? forceState : drawer.classList.contains("hidden");
      drawer.classList.toggle("hidden", !shouldShow);
      if (shouldShow) {
        document.getElementById("inpNewSubjectName").value = "";
        document.getElementById("inpNewSubjectName").focus();
      }
    }

    async function createNewSubjectSheet() {
      const inp = document.getElementById("inpNewSubjectName");
      const rawName = inp.value.trim();
      if (!rawName) {
        alert("Ketik nama mata pelajaran terlebih dahulu (contoh: Bahasa Indonesia atau IPAS).");
        return;
      }

      const btn = document.getElementById("btnCreateSubject");
      btn.disabled = true;
      btn.textContent = "Membuat...";
      try {
        const res = await apiPost({
          action: "teacher_create_subject",
          password: teacherData.password,
          subject_name: rawName
        });
        if (!res.ok) {
          alert(res.error || "Gagal membuat mata pelajaran.");
          return;
        }
        teacherData = Object.assign({ password: teacherData.password }, res);
        toggleNewSubjectDrawer(false);
        renderTeacherUI();
        if (res.createdSubject && res.createdSubject.mapel) {
          populateImportMapelSelect(res.createdSubject.mapel);
          showTToast(`Mata pelajaran "${res.createdSubject.label}" berhasil ditambahkan dan siap diisi soal.`);
        }
      } catch (err) {
        alert("Gagal membuat mapel: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Buat Mapel";
      }
    }

    let currentImportSubmode = "visual";
    function switchImportSubmode(mode) {
      currentImportSubmode = mode;
      document.getElementById("impVisualBox").classList.toggle("hidden", mode !== "visual");
      document.getElementById("impBulkBox").classList.toggle("hidden", mode !== "bulk");
      document.getElementById("subBtnVisual").classList.toggle("active", mode === "visual");
      document.getElementById("subBtnBulk").classList.toggle("active", mode === "bulk");
    }

    function toggleFormatGuide() {
      document.getElementById("impFormatGuide").classList.toggle("hidden");
    }

    function fillSampleBulkText() {
      document.getElementById("impRawText").value =
        "[STIMULUS]\n" +
        "Bacalah teks berikut!\n" +
        "Hutan mangrove di pesisir utara Jakarta memiliki peran penting dalam menahan abrasi air laut. Selain menjadi benteng alami dari gelombang pasang, akar-akar pohon bakau juga menjadi tempat berlindung berbagai jenis ikan.\n" +
        "[/STIMULUS]\n\n" +
        "1. Ide pokok paragraf tersebut adalah ...\n" +
        "A. Jenis-jenis ikan di pesisir utara Jakarta\n" +
        "B. Peran penting hutan mangrove di pesisir utara Jakarta\n" +
        "C. Cara menanam pohon bakau untuk mencegah pasang\n" +
        "D. Kerusakan pantai akibat abrasi air laut\n" +
        "Kunci: B\n\n" +
        "2. Manakah pernyataan yang sesuai dengan isi teks di atas? (Pilih lebih dari satu)\n" +
        "A. Hutan mangrove menahan abrasi air laut\n" +
        "B. Pohon bakau merusak ekosistem ikan\n" +
        "C. Akar pohon bakau menjadi tempat berlindung ikan\n" +
        "D. Abrasi hanya terjadi di daerah pegunungan\n" +
        "Kunci: A, C\n" +
        "[/GRUP]\n\n" +
        "3. Tentukan Benar atau Salah untuk setiap pernyataan operasi bilangan berikut!\n" +
        "A. Hasil dari 1,5 + 2,25 adalah 3,75\n" +
        "B. Pecahan 3/4 senilai dengan 0,80\n" +
        "C. KPK dari 6 dan 8 adalah 24\n" +
        "Kategori: Benar | Salah\n" +
        "Kunci: A=Benar, B=Salah, C=Benar";
    }

    async function importFromGoogleDocUrl() {
      const urlInput = document.getElementById("inpGoogleDocUrl");
      const docUrl = (urlInput.value || "").trim();
      const statusEl = document.getElementById("gdocImportStatus");
      const btn = document.getElementById("btnImportGoogleDoc");

      if (!docUrl) {
        alert("Tempelkan link Google Docs terlebih dahulu.");
        urlInput.focus();
        return;
      }

      btn.disabled = true;
      btn.textContent = "Membaca Google Docs...";
      statusEl.innerHTML = `<strong style="color:#0d6efd;">Sedang membaca struktur tabel, teks, dan gambar dari Google Docs...</strong>`;

      try {
        const res = await apiPost({
          action: "teacher_import_google_doc",
          password: teacherData.password,
          doc_url: docUrl
        });

        if (!res.ok) {
          statusEl.innerHTML = `<span style="color:#dc2626; font-weight:600;">${esc(res.error || "Gagal membaca Google Docs.")}</span>`;
          return;
        }

        const items = res.questions || [];
        if (items.length === 0) {
          statusEl.innerHTML = `<span style="color:#dc2626;">Dokumen "${esc(res.doc_title || "")}" terbaca, tetapi belum ditemukan nomor soal atau tabel metadata "No Soal".</span>`;
          return;
        }

        draftQuestions = draftQuestions.concat(items);
        renderDraftCards();

        const imgNote = res.extracted_images > 0 ? ` dan ${res.extracted_images} gambar` : "";
        statusEl.innerHTML = `<span style="color:#16a34a; font-weight:700;">Berhasil menarik ${items.length} soal${imgNote} dari "${esc(res.doc_title || "Google Docs")}". Silakan cek &amp; koreksi di pratinjau bawah.</span>`;
        document.getElementById("impPreviewSection").scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (err) {
        statusEl.innerHTML = `<span style="color:#dc2626;">Gangguan koneksi: ${esc(err.message)}</span>`;
      } finally {
        btn.disabled = false;
        btn.textContent = "Tarik Soal dari Google Docs";
      }
    }

    async function createBlankGoogleDocTemplate() {
      const btn = document.getElementById("btnCreateGdocTemplate");
      const banner = document.getElementById("gdocTemplateResultBanner");
      btn.disabled = true;
      btn.textContent = "Membuat Google Docs...";
      banner.classList.add("hidden");

      try {
        const res = await apiPost({
          action: "teacher_create_template_doc",
          password: teacherData.password
        });
        if (!res.ok) {
          alert(res.error || "Gagal membuat template Google Docs.");
          return;
        }
        banner.innerHTML = `
          <div>
            <strong>Template Master Siap:</strong> ${esc(res.doc_title)}
            <div style="font-size:11px; color:#15803d; margin-top:2px;">Klik <strong>File → Make a copy</strong> di Google Docs untuk menyalin ke Drive masing-masing guru.</div>
          </div>
          <a href="${esc(res.doc_url)}" target="_blank" rel="noopener" class="btn-token-refresh" style="text-decoration:none;">
            Buka Template Master ↗
          </a>
        `;
        banner.classList.remove("hidden");
        window.open(res.doc_url, "_blank", "noopener");
      } catch (err) {
        alert("Gagal membuat Google Docs: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "📄 Buat Template di Google Docs";
      }
    }

    function parseBulkTextToDraft() {
      const raw = (document.getElementById("impRawText").value || "").trim();
      if (!raw) {
        alert("Tempelkan teks soal atau upload file .docx terlebih dahulu.");
        return;
      }
      const parsed = parseQuestionsFromStructuredText(raw, {});
      if (parsed.length === 0) {
        alert("Format soal tidak dikenali. Pastikan tiap soal diawali nomor (contoh: 1. Pertanyaan...) dan pilihan A. B. C. D.");
        return;
      }
      draftQuestions = draftQuestions.concat(parsed);
      renderDraftCards();
      document.getElementById("impPreviewSection").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function parseQuestionsFromStructuredText(rawText, imgMap) {
      const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const questions = [];
      let curr = null;
      let activeField = "pertanyaan";

      let inStimulusBlock = false;
      let activeGroupId = "";
      let activeGroupLabel = "";
      let activeStimulusText = "";
      let activeStimulusImg = "";

      const finalizeCurrent = () => {
        if (!curr) return;
        curr.pertanyaan = curr.pertanyaan.trim();
        curr.opsi_a = curr.opsi_a.trim();
        curr.opsi_b = curr.opsi_b.trim();
        curr.opsi_c = curr.opsi_c.trim();
        curr.opsi_d = curr.opsi_d.trim();

        if (!curr.kunci && curr.boldHints.length > 0) {
          curr.kunci = curr.boldHints.join(", ");
        }

        // Jika datang dari [[META_BENTUK:...]]
        if (curr.metaBentuk) {
          const b = curr.metaBentuk.toUpperCase();
          if (b.includes("KATEGORI")) curr.tipe_soal = "KATEGORI";
          else if (b.includes("MCMA") || b.includes("KOMPLEKS")) curr.tipe_soal = "MCMA";
          else curr.tipe_soal = "PG";
        }

        if (curr.metaCatPair && !curr.label_kategori) {
          curr.label_kategori = curr.metaCatPair.replace(/\s*\|\s*/g, "|").trim();
        }

        // Jika kunci berupa daftar label berurutan (misal "Benar, Benar, Salah" pada KATEGORI)
        if (curr.kunci && !curr.kunci.includes("=")) {
          const trimmedK = curr.kunci.trim();
          const hasCommaWords = /,/.test(trimmedK) && parseLetterListClient(trimmedK).length === 0;
          if (curr.tipe_soal === "KATEGORI" || hasCommaWords) {
            const catLabels = trimmedK.split(/[,;]+/).map(x => x.trim()).filter(Boolean);
            const filledStmtLetters = ["A", "B", "C", "D"].filter(L => curr["opsi_" + L.toLowerCase()] !== "");
            const targetLetters = filledStmtLetters.length > 0 ? filledStmtLetters : ["A", "B", "C", "D"];
            if (catLabels.length > 0) {
              curr.tipe_soal = "KATEGORI";
              if (!curr.label_kategori) {
                const uniq = Array.from(new Set(catLabels));
                curr.label_kategori = uniq.length >= 2 ? `${uniq[0]}|${uniq[1]}` : "Benar|Salah";
              }
              const mapped = [];
              targetLetters.forEach((L, idx) => {
                if (catLabels[idx]) mapped.push(`${L}=${catLabels[idx]}`);
              });
              curr.kunci = mapped.join(", ");
            }
          }
        }

        if (!curr.metaBentuk) {
          if (curr.kunci.includes("=")) {
            curr.tipe_soal = "KATEGORI";
            if (!curr.label_kategori) curr.label_kategori = "Benar|Salah";
          } else if (parseLetterListClient(curr.kunci).length > 1) {
            curr.tipe_soal = "MCMA";
          } else {
            curr.tipe_soal = "PG";
          }
        }

        if (curr.pertanyaan || curr.gambar_soal) {
          questions.push(curr);
        }
        curr = null;
      };

      const extractTokensFromLine = (lineStr, targetField) => {
        let cleaned = lineStr;
        if (cleaned.includes("[[BOLD_OPT]]")) {
          cleaned = cleaned.replace("[[BOLD_OPT]]", "").trim();
          if (curr && ["A", "B", "C", "D"].includes(targetField) && !curr.boldHints.includes(targetField)) {
            curr.boldHints.push(targetField);
          }
        }
        const imgMatches = cleaned.match(/\[\[IMG_\d+\]\]/g);
        if (imgMatches) {
          imgMatches.forEach(tok => {
            const dataUrl = (imgMap && imgMap[tok]) || "";
            if (dataUrl) {
              if (inStimulusBlock) {
                if (!activeStimulusImg) activeStimulusImg = dataUrl;
              } else if (curr) {
                if (targetField === "A" && !curr.gambar_a) curr.gambar_a = dataUrl;
                else if (targetField === "B" && !curr.gambar_b) curr.gambar_b = dataUrl;
                else if (targetField === "C" && !curr.gambar_c) curr.gambar_c = dataUrl;
                else if (targetField === "D" && !curr.gambar_d) curr.gambar_d = dataUrl;
                else if (!curr.gambar_soal) curr.gambar_soal = dataUrl;
              }
            }
            cleaned = cleaned.replace(tok, "").trim();
          });
        }
        return cleaned;
      };

      lines.forEach(line => {
        if (/^\[STIMULUS\]$/i.test(line)) {
          finalizeCurrent();
          inStimulusBlock = true;
          draftGroupCounter++;
          activeGroupId = "DRAFT_GRUP_" + draftGroupCounter;
          activeStimulusText = "";
          activeStimulusImg = "";
          return;
        }
        if (/^\[\/STIMULUS\]$/i.test(line)) {
          inStimulusBlock = false;
          return;
        }
        if (/^\[\/GRUP\]$/i.test(line)) {
          finalizeCurrent();
          activeGroupId = "";
          activeStimulusText = "";
          activeStimulusImg = "";
          return;
        }

        if (inStimulusBlock) {
          const cleanStim = extractTokensFromLine(line, "stimulus");
          if (cleanStim) {
            activeStimulusText += (activeStimulusText ? "\n" : "") + cleanStim;
          }
          return;
        }

        // Kategori: Benar | Salah
        const catMatch = line.match(/^kategori\s*[:=\-]?\s*(.+)$/i);
        if (catMatch && curr) {
          curr.label_kategori = catMatch[1].replace(/\s*\|\s*/g, "|").trim();
          curr.tipe_soal = "KATEGORI";
          return;
        }

        // Kunci: B | Kunci: A, C | Kunci: A=Benar, B=Salah, C=Benar
        const keyMatch = line.match(/^(?:kunci(?:\s*jawaban)?|jawaban)\s*[:=\-]?\s*(.+)$/i);
        if (keyMatch && curr) {
          const rawKeyVal = keyMatch[1].trim();
          if (rawKeyVal.includes("=")) {
            const pairs = [];
            rawKeyVal.split(/[,;]+/).forEach(p => {
              const pm = p.trim().match(/^([A-Da-d])\s*[:=]\s*(.+)$/);
              if (pm) pairs.push(`${pm[1].toUpperCase()}=${pm[2].trim()}`);
            });
            curr.kunci = pairs.join(", ");
          } else {
            const letters = parseLetterListClient(rawKeyVal);
            curr.kunci = letters.join(", ");
          }
          return;
        }

        const bobotMatch = line.match(/^bobot\s*[:=\-]?\s*(\d+)/i);
        if (bobotMatch && curr) {
          curr.bobot = Math.max(1, Number(bobotMatch[1]) || 1);
          return;
        }

        const metaGrupMatch = line.match(/^\[\[META_GRUP:(.+?)\]\]$/i);
        if (metaGrupMatch) {
          finalizeCurrent();
          const gLabel = metaGrupMatch[1].trim();
          if (!activeGroupId || activeGroupLabel !== gLabel) {
            draftGroupCounter++;
            activeGroupId = "DRAFT_GRUP_" + draftGroupCounter;
            activeGroupLabel = gLabel;
          }
          return;
        }

        const metaBentukMatch = line.match(/^\[\[META_BENTUK:(.+?)\]\]$/i);
        if (metaBentukMatch && curr) {
          curr.metaBentuk = metaBentukMatch[1].trim();
          return;
        }

        const metaCatPairMatch = line.match(/^\[\[META_CAT_PAIR:(.+?)\]\]$/i);
        if (metaCatPairMatch && curr) {
          curr.metaCatPair = metaCatPairMatch[1].trim();
          curr.tipe_soal = "KATEGORI";
          return;
        }

        const metaKunciMatch = line.match(/^\[\[META_KUNCI:(.+?)\]\]$/i);
        if (metaKunciMatch && curr) {
          const rawK = metaKunciMatch[1].trim();
          if (rawK.includes("=")) {
            const pairs = [];
            rawK.split(/[,;]+/).forEach(p => {
              const pm = p.trim().match(/^([A-Da-d])\s*[:=]\s*(.+)$/);
              if (pm) pairs.push(`${pm[1].toUpperCase()}=${pm[2].trim()}`);
            });
            curr.kunci = pairs.join(", ");
          } else if (parseLetterListClient(rawK).length > 0 && !/,/.test(rawK)) {
            curr.kunci = parseLetterListClient(rawK).join(", ");
          } else {
            curr.kunci = rawK;
          }
          return;
        }

        const qStartMatch = line.match(/^(\d{1,3})\s*[\.\)]\s*(.*)$/);
        if (qStartMatch) {
          finalizeCurrent();
          curr = {
            pertanyaan: "",
            gambar_soal: activeGroupId ? activeStimulusImg : "",
            opsi_a: "",
            opsi_b: "",
            opsi_c: "",
            opsi_d: "",
            kunci: "",
            bobot: 1,
            gambar_a: "",
            gambar_b: "",
            gambar_c: "",
            gambar_d: "",
            tipe_soal: "PG",
            label_kategori: "",
            id_grup: activeGroupId,
            teks_stimulus: activeGroupId ? activeStimulusText : "",
            metaBentuk: "",
            metaCatPair: "",
            boldHints: []
          };
          activeField = "pertanyaan";
          const rest = extractTokensFromLine(qStartMatch[2], "pertanyaan");
          if (rest) curr.pertanyaan = rest;
          return;
        }

        if (!curr) return;

        const optMatch = line.match(/^([A-Da-d])\s*[\.\)]\s*(.*)$/);
        if (optMatch) {
          const letter = optMatch[1].toUpperCase();
          activeField = letter;
          const optText = extractTokensFromLine(optMatch[2], letter);
          if (letter === "A") curr.opsi_a = optText;
          else if (letter === "B") curr.opsi_b = optText;
          else if (letter === "C") curr.opsi_c = optText;
          else if (letter === "D") curr.opsi_d = optText;
          return;
        }

        const contText = extractTokensFromLine(line, activeField);
        if (!contText) return;
        if (activeField === "pertanyaan") {
          curr.pertanyaan += (curr.pertanyaan ? "\n" : "") + contText;
        } else if (activeField === "A") {
          curr.opsi_a += (curr.opsi_a ? " " : "") + contText;
        } else if (activeField === "B") {
          curr.opsi_b += (curr.opsi_b ? " " : "") + contText;
        } else if (activeField === "C") {
          curr.opsi_c += (curr.opsi_c ? " " : "") + contText;
        } else if (activeField === "D") {
          curr.opsi_d += (curr.opsi_d ? " " : "") + contText;
        }
      });

      finalizeCurrent();
      return questions;
    }

    // Preview & Live Editor (Mendukung PG, MCMA, KATEGORI, dan Soal Grup)
    function validateSingleDraft(q) {
      const errors = [];
      const tipe = (q.tipe_soal || "PG").toUpperCase();
      if (!q.pertanyaan && !q.gambar_soal) errors.push("Teks soal kosong");

      if (tipe === "KATEGORI") {
        const filled = ["A", "B", "C", "D"].filter(k => (q["opsi_" + k.toLowerCase()] || "").trim() !== "");
        if (filled.length < 1) errors.push("Minimal 1 pernyataan");
        const kMap = parseCategoryMapClient(q.kunci);
        const missingKeys = filled.filter(k => !kMap[k]);
        if (missingKeys.length > 0) errors.push("Kunci baris " + missingKeys.join(",") + " belum dipilih");
      } else if (tipe === "MCMA") {
        const filled = ["A", "B", "C", "D"].filter(k => (q["opsi_" + k.toLowerCase()] || "").trim() !== "" || q["gambar_" + k.toLowerCase()]);
        if (filled.length < 2) errors.push("Minimal 2 opsi");
        if (parseLetterListClient(q.kunci).length === 0) errors.push("Kunci MCMA belum dipilih");
      } else {
        const filled = ["A", "B", "C", "D"].filter(k => (q["opsi_" + k.toLowerCase()] || "").trim() !== "" || q["gambar_" + k.toLowerCase()]);
        if (filled.length < 2) errors.push("Minimal 2 pilihan");
        const k = String(q.kunci || "").toUpperCase();
        if (!["A", "B", "C", "D"].includes(k)) errors.push("Kunci belum dipilih");
        else if (!filled.includes(k)) errors.push("Opsi kunci " + k + " kosong");
      }
      return errors;
    }

    function renderDraftCards() {
      const section = document.getElementById("impPreviewSection");
      const badge = document.getElementById("badgeDraftQuestions");
      if (badge) badge.textContent = draftQuestions.length;

      if (draftQuestions.length === 0) {
        section.classList.add("hidden");
        return;
      }

      section.classList.remove("hidden");
      document.getElementById("draftTotalCount").textContent = draftQuestions.length;

      const mapel = document.getElementById("impSelMapel").value;
      const kode = (document.getElementById("impKodePaket").value || "").trim() || "TO-1";
      const info = (teacherData.catalog || {})[mapel];
      const baseNo = (info && info.maxNoByPaket && info.maxNoByPaket[kode]) ? info.maxNoByPaket[kode] : 0;

      let invalidCount = 0;
      const container = document.getElementById("draftCardsContainer");

      container.innerHTML = draftQuestions.map((q, idx) => {
        const errs = validateSingleDraft(q);
        const isInvalid = errs.length > 0;
        if (isInvalid) invalidCount++;
        const targetNo = baseNo + idx + 1;
        const tipe = (q.tipe_soal || "PG").toUpperCase();

        const statusTag = isInvalid
          ? `<span class="st-badge alert">${esc(errs.join(" • "))}</span>`
          : `<span class="st-badge done">Siap Simpan</span>`;

        const grupTag = q.id_grup
          ? `<span class="st-badge working">Grup Stimulus</span>`
          : "";

        const stimPreview = q.teks_stimulus
          ? `<div style="font-size:11.5px; color:#1e3a8a; background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:7px 10px; margin-bottom:8px;">
               <strong>Wacana Bersama:</strong> ${esc(q.teks_stimulus.slice(0, 140))}${q.teks_stimulus.length > 140 ? "..." : ""}
             </div>`
          : "";

        const imgBlock = q.gambar_soal
          ? `<div class="preview-img-strip">
               <img src="${esc(q.gambar_soal)}" alt="Gambar Soal ${targetNo}" />
               <div style="display:flex; flex-direction:column; gap:6px;">
                 <span style="font-size:11.5px; color:#334155; font-weight:600;">Gambar terlampir (${formatDataUrlKb(q.gambar_soal)} • auto-upload Drive)</span>
                 <div style="display:flex; gap:6px;">
                   <button type="button" class="btn-mini-link" onclick="replaceDraftImage(${idx})">Ganti Gambar</button>
                   <button type="button" class="btn-mini-link" style="color:#dc2626;" onclick="removeDraftImage(${idx})">Hapus Gambar</button>
                 </div>
               </div>
             </div>`
          : `<div style="margin-bottom:8px;">
               <button type="button" class="btn-mini-link" onclick="replaceDraftImage(${idx})">+ Sisipkan Gambar Soal</button>
             </div>`;

        let optsEditorHtml = "";
        if (tipe === "KATEGORI") {
          const cats = (q.label_kategori || "Benar|Salah").split("|");
          const l1 = (cats[0] || "Benar").trim();
          const l2 = (cats[1] || "Salah").trim();
          const kMap = parseCategoryMapClient(q.kunci);
          const letters = ["A", "B", "C", "D"];

          optsEditorHtml = `
            <div style="display:flex; flex-direction:column; gap:7px;">
              ${letters.map(l => {
                const fieldName = "opsi_" + l.toLowerCase();
                const val = q[fieldName] || "";
                const cur = kMap[l] || "";
                return `
                  <div class="preview-opt-item ${cur ? "is-key" : ""}" style="justify-content:space-between;">
                    <span style="font-weight:800; font-size:12px; color:#334155; width:20px;">${l}.</span>
                    <input type="text" class="preview-opt-input" value="${esc(val)}" placeholder="Pernyataan ${l}..." oninput="updateDraftField(${idx}, '${fieldName}', this.value)" />
                    <div class="cat-toggle-pair">
                      <button type="button" class="cat-toggle-btn ${cur === l1 ? "selected-1" : ""}" onclick="updateDraftCatRow(${idx}, '${l}', '${esc(l1)}')">${esc(l1)}</button>
                      <button type="button" class="cat-toggle-btn ${cur === l2 ? "selected-2" : ""}" onclick="updateDraftCatRow(${idx}, '${l}', '${esc(l2)}')">${esc(l2)}</button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        } else {
          const mcmaList = parseLetterListClient(q.kunci);
          const renderOptInput = (letter, fieldName, val) => {
            const isKey = tipe === "MCMA"
              ? mcmaList.includes(letter)
              : String(q.kunci || "").toUpperCase() === letter;
            const clickFn = tipe === "MCMA"
              ? `toggleDraftMcmaKey(${idx}, '${letter}')`
              : `updateDraftKey(${idx}, '${letter}')`;
            return `
              <div class="preview-opt-item ${isKey ? "is-key" : ""}">
                <button type="button" class="key-pill-radio" onclick="${clickFn}">${tipe === "MCMA" && isKey ? "✓" : letter}</button>
                <input type="text" class="preview-opt-input" value="${esc(val)}" placeholder="Isi pilihan ${letter}..." oninput="updateDraftField(${idx}, '${fieldName}', this.value)" />
              </div>
            `;
          };
          optsEditorHtml = `
            <div class="preview-opts-grid">
              ${renderOptInput("A", "opsi_a", q.opsi_a)}
              ${renderOptInput("B", "opsi_b", q.opsi_b)}
              ${renderOptInput("C", "opsi_c", q.opsi_c)}
              ${renderOptInput("D", "opsi_d", q.opsi_d)}
            </div>
          `;
        }

        return `
          <div class="preview-q-card ${isInvalid ? "invalid" : ""}">
            <div class="preview-q-header">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span style="background:#1e3a8a; color:#fff; font-size:11.5px; font-weight:700; padding:3px 10px; border-radius:7px;">
                  No. ${targetNo} (${esc(kode)}) • ${esc(tipe)}
                </span>
                ${grupTag}
                ${statusTag}
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <button type="button" class="btn-mini-link" style="color:#0d6efd; border-color:#93c5fd;" onclick="previewDraftAsStudent(${idx})">
                  👁 Tampilan Siswa
                </button>
                <button type="button" class="btn-mini-link" style="color:#dc2626; border-color:#fecaca;" onclick="deleteDraftQuestion(${idx})">
                  Hapus
                </button>
              </div>
            </div>

            ${stimPreview}
            <textarea class="preview-q-textarea" placeholder="Teks pertanyaan..." oninput="updateDraftField(${idx}, 'pertanyaan', this.value)">${esc(q.pertanyaan)}</textarea>
            ${hasMathNotation(q.pertanyaan) ? `<div class="math-live-preview"><span style="font-size:10.5px; font-weight:700; color:#1d4ed8;">Pratinjau Matematika: </span>${renderMathHtml(q.pertanyaan)}</div>` : ""}
            ${imgBlock}
            ${optsEditorHtml}
          </div>
        `;
      }).join("");

      const summaryEl = document.getElementById("draftValidationSummary");
      const reminderEl = document.getElementById("saveTargetReminder");
      const btnSave = document.getElementById("btnSaveDraftToSheet");
      const mapelLabel = info ? info.label : mapel;

      if (invalidCount > 0) {
        summaryEl.innerHTML = `<span style="color:#dc2626; font-weight:700;">Ada ${invalidCount} soal yang belum lengkap (cek bingkai merah di bawah).</span>`;
        reminderEl.innerHTML = `<span style="color:#dc2626; font-weight:600;">Lengkapi ${invalidCount} soal yang ditandai merah sebelum menyimpan.</span>`;
        btnSave.disabled = true;
      } else {
        summaryEl.innerHTML = `<span style="color:#16a34a; font-weight:600;">Semua ${draftQuestions.length} soal sudah valid dan siap disimpan.</span>`;
        reminderEl.innerHTML = `Tujuan: Mapel <strong>${esc(mapelLabel || "-")}</strong> • Paket <strong>${esc(kode)}</strong> (No. ${baseNo + 1} s.d. ${baseNo + draftQuestions.length})`;
        btnSave.disabled = !mapel || !kode;
      }
    }

    function updateDraftField(idx, field, val) {
      if (!draftQuestions[idx]) return;
      draftQuestions[idx][field] = val;
      const card = document.querySelectorAll("#draftCardsContainer .preview-q-card")[idx];
      if (card) {
        const errs = validateSingleDraft(draftQuestions[idx]);
        card.classList.toggle("invalid", errs.length > 0);
      }
      refreshDraftSaveBarOnly();
    }

    function refreshDraftSaveBarOnly() {
      const mapel = document.getElementById("impSelMapel").value;
      const kode = (document.getElementById("impKodePaket").value || "").trim() || "TO-1";
      const info = (teacherData.catalog || {})[mapel];
      const baseNo = (info && info.maxNoByPaket && info.maxNoByPaket[kode]) ? info.maxNoByPaket[kode] : 0;
      let invalidCount = 0;
      draftQuestions.forEach(q => { if (validateSingleDraft(q).length > 0) invalidCount++; });

      const btnSave = document.getElementById("btnSaveDraftToSheet");
      const reminderEl = document.getElementById("saveTargetReminder");
      const mapelLabel = info ? info.label : mapel;
      if (invalidCount > 0) {
        reminderEl.innerHTML = `<span style="color:#dc2626; font-weight:600;">Masih ada ${invalidCount} soal yang perlu dilengkapi.</span>`;
        btnSave.disabled = true;
      } else {
        reminderEl.innerHTML = `Tujuan: Mapel <strong>${esc(mapelLabel || "-")}</strong> • Paket <strong>${esc(kode)}</strong> (No. ${baseNo + 1} s.d. ${baseNo + draftQuestions.length})`;
        btnSave.disabled = !mapel || !kode;
      }
    }

    function updateDraftKey(idx, letter) {
      if (!draftQuestions[idx]) return;
      draftQuestions[idx].kunci = letter;
      renderDraftCards();
    }

    function toggleDraftMcmaKey(idx, letter) {
      if (!draftQuestions[idx]) return;
      const list = parseLetterListClient(draftQuestions[idx].kunci);
      const pos = list.indexOf(letter);
      if (pos !== -1) list.splice(pos, 1);
      else list.push(letter);
      draftQuestions[idx].kunci = ["A", "B", "C", "D"].filter(l => list.includes(l)).join(", ");
      renderDraftCards();
    }

    function updateDraftCatRow(idx, rowLetter, chosenLabel) {
      if (!draftQuestions[idx]) return;
      const map = parseCategoryMapClient(draftQuestions[idx].kunci);
      map[rowLetter] = chosenLabel;
      draftQuestions[idx].kunci = ["A", "B", "C", "D"]
        .filter(k => map[k])
        .map(k => `${k}=${map[k]}`)
        .join(", ");
      renderDraftCards();
    }

    function replaceDraftImage(idx) {
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = "image/*";
      picker.onchange = () => {
        const file = picker.files && picker.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async e => {
          draftQuestions[idx].gambar_soal = await compressDataUrlImage(e.target.result, 1280, 0.85);
          renderDraftCards();
        };
        reader.readAsDataURL(file);
      };
      picker.click();
    }

    function removeDraftImage(idx) {
      if (!draftQuestions[idx]) return;
      draftQuestions[idx].gambar_soal = "";
      renderDraftCards();
    }

    function deleteDraftQuestion(idx) {
      draftQuestions.splice(idx, 1);
      renderDraftCards();
    }

    function clearAllDraftQuestions() {
      if (draftQuestions.length === 0) return;
      if (!confirm("Hapus semua soal di daftar pratinjau ini?")) return;
      draftQuestions = [];
      renderDraftCards();
    }

    async function submitDraftQuestionsToSheet() {
      const mapel = document.getElementById("impSelMapel").value;
      const kodePaket = (document.getElementById("impKodePaket").value || "").trim();

      if (!mapel) {
        alert("Pilih atau buat Mata Pelajaran terlebih dahulu.");
        return;
      }
      if (!kodePaket) {
        alert("Isi Kode Paket terlebih dahulu (misal TO-1 atau TO-2).");
        return;
      }
      if (draftQuestions.length === 0) return;

      const btn = document.getElementById("btnSaveDraftToSheet");
      btn.disabled = true;

      const CHUNK_SIZE = 8;
      let totalInserted = 0;
      let totalImages = 0;
      let firstNo = null;
      let lastNo = null;
      let latestRes = null;

      try {
        for (let i = 0; i < draftQuestions.length; i += CHUNK_SIZE) {
          const chunk = draftQuestions.slice(i, i + CHUNK_SIZE);
          btn.textContent = `Menyimpan soal ${i + 1}–${Math.min(draftQuestions.length, i + CHUNK_SIZE)} dari ${draftQuestions.length}...`;

          const res = await apiPost({
            action: "teacher_import_questions",
            password: teacherData.password,
            mapel: mapel,
            kode_paket: kodePaket,
            questions: chunk
          });

          if (!res.ok) {
            throw new Error(res.error || "Gagal menyimpan sebagian soal.");
          }

          latestRes = res;
          if (res.importSummary) {
            totalInserted += res.importSummary.inserted_count || chunk.length;
            totalImages += res.importSummary.uploaded_images || 0;
            if (firstNo === null) firstNo = res.importSummary.start_no;
            lastNo = res.importSummary.end_no;
          }
        }

        if (latestRes) {
          teacherData = Object.assign({ password: teacherData.password }, latestRes);
        }

        const savedMapelLabel = (latestRes && latestRes.importSummary && latestRes.importSummary.mapel_label) || mapel;
        draftQuestions = [];
        document.getElementById("impRawText").value = "";
                renderTeacherUI();
        populateImportMapelSelect(mapel);
        renderDraftCards();

        const imgNote = totalImages > 0 ? ` (${totalImages} gambar otomatis di-upload ke Google Drive)` : "";
        showTToast(
          `Berhasil menyimpan ${totalInserted} soal ke mapel "${savedMapelLabel}" paket "${kodePaket}" (No. ${firstNo} s.d. ${lastNo})${imgNote}.`
        );
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (err) {
        alert("Terjadi gangguan saat menyimpan: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan ke Bank Soal";
      }
    }

    function estimateDataUrlBytes(dataUrl) {
      if (!dataUrl || typeof dataUrl !== "string") return 0;
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx === -1) return 0;
      const b64Len = dataUrl.length - commaIdx - 1;
      return Math.round(b64Len * 0.75);
    }

    function formatDataUrlKb(dataUrl) {
      const bytes = estimateDataUrlBytes(dataUrl);
      if (bytes <= 0) return "Link Eksternal";
      const kb = Math.max(1, Math.round(bytes / 1024));
      return kb + " KB";
    }

    function compressDataUrlImage(dataUrl, maxWidth, initialQuality) {
      const TARGET_MAX_BYTES = 280 * 1024;
      return new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
          let currMaxW = maxWidth || 1280;
          let q = initialQuality || 0.85;
          let bestOutput = dataUrl;

          for (let attempt = 0; attempt < 8; attempt++) {
            let w = img.width;
            let h = img.height;
            if (w > currMaxW) {
              h = Math.round((h * currMaxW) / w);
              w = currMaxW;
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);

            bestOutput = canvas.toDataURL("image/jpeg", q);
            const sizeBytes = estimateDataUrlBytes(bestOutput);

            if (sizeBytes <= TARGET_MAX_BYTES) {
              break;
            }

            if (q > 0.52) {
              q = Math.max(0.48, +(q - 0.1).toFixed(2));
            } else {
              currMaxW = Math.max(640, Math.round(currMaxW * 0.82));
            }
          }

          resolve(bestOutput);
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
      });
    }

    /* ========================================================================
       UTILITAS
       ======================================================================== */
    let selectedSessionShuffleMode = "KATEGORI_SOAL";

    function selectSessionShuffleMode(mode) {
      const allowed = ["KATEGORI_SOAL", "KATEGORI_DAN_OPSI", "SEMUA_SOAL", "TANPA_ACAK"];
      selectedSessionShuffleMode = allowed.includes(mode) ? mode : "KATEGORI_SOAL";
      document.getElementById("cardAcakKategoriSoal").classList.toggle("active", selectedSessionShuffleMode === "KATEGORI_SOAL");
      document.getElementById("cardAcakKategoriOpsi").classList.toggle("active", selectedSessionShuffleMode === "KATEGORI_DAN_OPSI");
      document.getElementById("cardAcakSemuaSoal").classList.toggle("active", selectedSessionShuffleMode === "SEMUA_SOAL");
      document.getElementById("cardTanpaAcak").classList.toggle("active", selectedSessionShuffleMode === "TANPA_ACAK");
    }

    function formatShuffleLabelShort(mode) {
      const m = String(mode || "KATEGORI_SOAL").toUpperCase();
      if (m === "KATEGORI_DAN_OPSI") return "Per Kategori + Opsi";
      if (m === "SEMUA_SOAL") return "Acak Semua";
      if (m === "TANPA_ACAK") return "Urutan Asli";
      return "Per Kategori";
    }

    /**
     * Mengelompokkan soal menjadi blok (soal grup tetap menyatu dalam 1 blok),
     * lalu mengacak sesuai mode_acak sesi:
     * - KATEGORI_SOAL     : urutan kategori (PG -> MCMA -> KATEGORI) terjaga; blok di dalam tiap kategori diacak; opsi tetap.
     * - KATEGORI_DAN_OPSI : sama seperti KATEGORI_SOAL + posisi pilihan A-B-C-D pada PG & MCMA diacak.
     * - SEMUA_SOAL        : seluruh blok diacak lintas kategori; opsi tetap.
     * - TANPA_ACAK        : urutan asli sesuai bank soal.
     */
    function applySessionQuestionShuffle(questions, modeAcak) {
      const mode = String(modeAcak || "KATEGORI_SOAL").toUpperCase();
      const rawList = Array.isArray(questions) ? questions.slice() : [];
      if (rawList.length === 0) return [];

      // Bangun blok (soal dengan id_grup yang sama tetap berurutan)
      const blocks = [];
      const groupMap = {};
      rawList.forEach(q => {
        const gid = String(q.id_grup || "").trim();
        if (gid) {
          if (!groupMap[gid]) {
            groupMap[gid] = {
              type: (q.tipe_soal || "PG").toUpperCase(),
              items: []
            };
            blocks.push(groupMap[gid]);
          }
          groupMap[gid].items.push(q);
        } else {
          blocks.push({
            type: (q.tipe_soal || "PG").toUpperCase(),
            items: [q]
          });
        }
      });

      let orderedBlocks = [];
      if (mode === "TANPA_ACAK") {
        orderedBlocks = blocks;
      } else if (mode === "SEMUA_SOAL") {
        orderedBlocks = shuffleArray(blocks);
      } else {
        // KATEGORI_SOAL atau KATEGORI_DAN_OPSI: kelompokkan per tipe (PG dulu, lalu MCMA, lalu KATEGORI)
        const orderRank = { PG: 1, MCMA: 2, KATEGORI: 3 };
        const byType = {};
        blocks.forEach(blk => {
          const t = orderRank[blk.type] ? blk.type : "PG";
          if (!byType[t]) byType[t] = [];
          byType[t].push(blk);
        });

        const sortedTypes = Object.keys(byType).sort((a, b) => (orderRank[a] || 9) - (orderRank[b] || 9));
        sortedTypes.forEach(t => {
          const shuffledInType = shuffleArray(byType[t]);
          shuffledInType.forEach(blk => orderedBlocks.push(blk));
        });
      }

      const shouldShuffleOptions = mode === "KATEGORI_DAN_OPSI";
      const flattened = [];

      orderedBlocks.forEach(blk => {
        blk.items.forEach(item => {
          const t = (item.tipe_soal || "PG").toUpperCase();
          if (shouldShuffleOptions && (t === "PG" || t === "MCMA") && item.opsi) {
            flattened.push(shuffleSingleQuestionOptionsClient(item));
          } else {
            flattened.push(item);
          }
        });
      });

      return flattened;
    }

    /**
     * Mengacak posisi pilihan A, B, C, D untuk satu soal PG / MCMA.
     * Menjaga opsi kosong tetap di akhir bila ada.
     */
    function shuffleSingleQuestionOptionsClient(q) {
      const keys = ["A", "B", "C", "D"];
      const populated = keys.filter(k => {
        const o = (q.opsi && q.opsi[k]) || {};
        return Boolean((o.text && String(o.text).trim()) || (o.img && String(o.img).trim()));
      });
      if (populated.length < 2) return q;

      const shuffledPopulated = shuffleArray(populated);
      const finalOrder = shuffledPopulated.concat(keys.filter(k => !populated.includes(k)));

      const newOpsi = {};
      keys.forEach((targetLetter, idx) => {
        const srcLetter = finalOrder[idx];
        newOpsi[targetLetter] = Object.assign({}, (q.opsi && q.opsi[srcLetter]) || { text: "", img: "" });
      });

      return Object.assign({}, q, { opsi: newOpsi });
    }

    function shuffleArray(arr) {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    }



    function formatNowIndonesian() {
      const d = new Date();
      const dd = String(d.getDate()).padStart(2, "0");
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const yyyy = d.getFullYear();
      const hh = String(d.getHours()).padStart(2, "0");
      const min = String(d.getMinutes()).padStart(2, "0");
      return `${dd}/${mm}/${yyyy}, ${hh}.${min}`;
    }

    function applyDriveImgFallback(imgEl) {
      if (imgEl.dataset.fallbackTried) {
        imgEl.classList.add("hidden");
        return;
      }
      imgEl.dataset.fallbackTried = "1";
      const match = imgEl.src.match(/\/d\/([a-zA-Z0-9_-]+)/);
      if (match && match[1]) {
        imgEl.src = `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1200`;
      } else {
        imgEl.classList.add("hidden");
      }
    }

    function openZoomImage(src) {
      if (!src) return;
      document.getElementById("zoomImgTarget").src = src;
      document.getElementById("zoomModal").classList.remove("hidden");
    }

    /* ========================================================================
       PETUNJUK MENJAWAB SISWA (BERSIH TANPA LABEL KATEGORI/TIPE SOAL)
       ======================================================================== */
    function getStudentInstructionHtml(q) {
      const tipe = (q.tipe_soal || "PG").toUpperCase();
      if (tipe === "MCMA") {
        return "Pilihlah <strong>lebih dari satu</strong> jawaban yang benar dengan memberi tanda centang pada kotak yang tersedia.";
      }
      if (tipe === "KATEGORI") {
        const cats = (q.label_kategori || "Benar|Salah").split("|");
        const c1 = (cats[0] || "Benar").trim();
        const c2 = (cats[1] || "Salah").trim();
        return `Tentukan <strong>${esc(c1)}</strong> atau <strong>${esc(c2)}</strong> untuk setiap pernyataan pada tabel di bawah ini.`;
      }
      return "Pilihlah <strong>satu</strong> jawaban yang paling tepat.";
    }

    /* ========================================================================
       MODAL PRATINJAU TAMPILAN SISWA UNTUK GURU
       ======================================================================== */
    let simPreviewList = [];
    let simPreviewIdx = 0;

    function openStudentViewModal(itemsArray, startIndex) {
      if (!Array.isArray(itemsArray) || itemsArray.length === 0) return;
      simPreviewList = itemsArray;
      simPreviewIdx = Math.max(0, Math.min(itemsArray.length - 1, startIndex || 0));
      renderStudentViewModal();
      document.getElementById("studentViewModal").classList.remove("hidden");
    }

    function closeStudentViewModal() {
      document.getElementById("studentViewModal").classList.add("hidden");
    }

    function stepStudentViewModal(delta) {
      const next = simPreviewIdx + delta;
      if (next < 0 || next >= simPreviewList.length) return;
      simPreviewIdx = next;
      renderStudentViewModal();
    }

    function renderStudentViewModal() {
      const item = simPreviewList[simPreviewIdx];
      if (!item) return;

      document.getElementById("simPreviewTitle").textContent =
        `Pratinjau Layar Siswa — Soal ${simPreviewIdx + 1} dari ${simPreviewList.length}`;

      const btnPrev = document.getElementById("btnSimPrev");
      const btnNext = document.getElementById("btnSimNext");
      btnPrev.classList.toggle("hidden", simPreviewList.length <= 1);
      btnNext.classList.toggle("hidden", simPreviewList.length <= 1);
      btnPrev.disabled = simPreviewIdx === 0;
      btnNext.disabled = simPreviewIdx === simPreviewList.length - 1;

      const splitGrid = document.getElementById("simSplitGrid");
      const stimPane = document.getElementById("simStimulusPane");
      const stimTextEl = document.getElementById("simStimulusText");
      const stimImgWrap = document.getElementById("simStimulusImgWrap");
      const stimImg = document.getElementById("simStimulusImg");
      const ansPane = document.getElementById("simAnswerPane");

      const hasStimText = Boolean(item.teks_stimulus && item.teks_stimulus.trim());
      const hasStimImg = Boolean(item.gambar_soal && item.gambar_soal.trim());

      if (hasStimText || hasStimImg) {
        splitGrid.classList.remove("single-col");
        stimPane.classList.remove("hidden");
        ansPane.classList.add("with-divider");

        if (hasStimText) {
          stimTextEl.innerHTML = renderMathHtml(item.teks_stimulus);
          stimTextEl.classList.remove("hidden");
        } else {
          stimTextEl.classList.add("hidden");
        }

        if (hasStimImg) {
          stimImgWrap.classList.remove("hidden");
          stimImg.src = item.gambar_soal;
          stimImg.onerror = () => applyDriveImgFallback(stimImg);
        } else {
          stimImgWrap.classList.add("hidden");
        }
      } else {
        splitGrid.classList.add("single-col");
        stimPane.classList.add("hidden");
        ansPane.classList.remove("with-divider");
      }

      document.getElementById("simInstructionText").innerHTML = getStudentInstructionHtml(item);
      document.getElementById("simQuestionText").innerHTML = renderMathHtml(item.pertanyaan || "(Teks pertanyaan belum diisi)");

      const tipe = (item.tipe_soal || "PG").toUpperCase();
      const opts = [
        { k: "A", text: item.opsi_a || "", img: item.gambar_a || "" },
        { k: "B", text: item.opsi_b || "", img: item.gambar_b || "" },
        { k: "C", text: item.opsi_c || "", img: item.gambar_c || "" },
        { k: "D", text: item.opsi_d || "", img: item.gambar_d || "" }
      ];
      const listEl = document.getElementById("simOptionsList");

      if (tipe === "MCMA") {
        listEl.innerHTML = opts.map(o => {
          if (!o.text && !o.img) return "";
          const imgTag = o.img ? `<img src="${esc(o.img)}" class="anbk-opt-img" onerror="applyDriveImgFallback(this)" />` : "";
          return `
            <div class="anbk-option-row" onclick="this.classList.toggle('selected'); this.querySelector('.anbk-checkbox').textContent = this.classList.contains('selected') ? '✓' : '';">
              <div class="anbk-checkbox"></div>
              <div class="anbk-opt-label">
                <div>${renderMathHtml(o.text)}</div>
                ${imgTag}
              </div>
            </div>
          `;
        }).join("");
      } else if (tipe === "KATEGORI") {
        const cats = (item.label_kategori || "Benar|Salah").split("|");
        const l1 = (cats[0] || "Benar").trim();
        const l2 = (cats[1] || "Salah").trim();
        const rowsHtml = opts.map(o => {
          if (!o.text && !o.img) return "";
          const imgTag = o.img ? `<img src="${esc(o.img)}" class="anbk-opt-img" onerror="applyDriveImgFallback(this)" />` : "";
          return `
            <tr>
              <td>
                <div>${renderMathHtml(o.text)}</div>
                ${imgTag}
              </td>
              <td class="cat-choice-cell" onclick="const tr=this.parentElement; tr.querySelectorAll('.cat-choice-cell').forEach(c=>c.classList.remove('chosen')); this.classList.add('chosen');">
                <span class="cat-radio-circle"></span>
              </td>
              <td class="cat-choice-cell" onclick="const tr=this.parentElement; tr.querySelectorAll('.cat-choice-cell').forEach(c=>c.classList.remove('chosen')); this.classList.add('chosen');">
                <span class="cat-radio-circle"></span>
              </td>
            </tr>
          `;
        }).join("");

        listEl.innerHTML = `
          <div class="anbk-cat-table-wrap">
            <table class="anbk-cat-table">
              <thead>
                <tr>
                  <th>Pernyataan</th>
                  <th>${esc(l1)}</th>
                  <th>${esc(l2)}</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        `;
      } else {
        listEl.innerHTML = opts.map(o => {
          if (!o.text && !o.img) return "";
          const imgTag = o.img ? `<img src="${esc(o.img)}" class="anbk-opt-img" onerror="applyDriveImgFallback(this)" />` : "";
          return `
            <div class="anbk-option-row" onclick="const p=this.parentElement; p.querySelectorAll('.anbk-option-row').forEach(r=>r.classList.remove('selected')); this.classList.add('selected');">
              <div class="anbk-radio"></div>
              <div class="anbk-opt-label">
                <div>${renderMathHtml(o.text)}</div>
                ${imgTag}
              </div>
            </div>
          `;
        }).join("");
      }
    }

    function previewBuilderAsStudent() {
      const isGroup = builderStructure === "GRUP";
      const sharedText = isGroup ? (document.getElementById("grpStimulusText").value || "").trim() : "";
      const sharedImg = isGroup ? builderGroupStimulusImg : "";

      const items = builderSubQuestions.map(sq => ({
        pertanyaan: sq.pertanyaan,
        gambar_soal: isGroup ? sharedImg : sq.gambar_soal,
        opsi_a: sq.opsi_a,
        opsi_b: sq.opsi_b,
        opsi_c: sq.opsi_c,
        opsi_d: sq.opsi_d,
        gambar_a: sq.gambar_a,
        gambar_b: sq.gambar_b,
        gambar_c: sq.gambar_c,
        gambar_d: sq.gambar_d,
        tipe_soal: sq.tipe_soal,
        label_kategori: `${sq.cat_label1 || "Benar"}|${sq.cat_label2 || "Salah"}`,
        teks_stimulus: sharedText
      }));
      openStudentViewModal(items, 0);
    }

    function previewDraftAsStudent(idx) {
      openStudentViewModal(draftQuestions, idx);
    }

    /* ========================================================================
       LIHAT & EDIT SOAL TERSIMPAN DI DATABASE (SPREADSHEET)
       ======================================================================== */
    let savedDbQuestions = [];
    let editingDbItem = null;

    function populateSavedBankFilters() {
      const selMapel = document.getElementById("savedSelMapel");
      if (!selMapel) return;
      const prevMapel = selMapel.value;
      const mapelKeys = Object.keys(teacherData.catalog || {});
      if (mapelKeys.length === 0) {
        selMapel.innerHTML = `<option value="">Belum ada Mata Pelajaran</option>`;
        document.getElementById("savedSelPaket").innerHTML = `<option value="">-</option>`;
        return;
      }
      selMapel.innerHTML = mapelKeys.map(m => {
        const item = teacherData.catalog[m];
        return `<option value="${esc(m)}">${esc(item.label)}</option>`;
      }).join("");
      if (prevMapel && teacherData.catalog[prevMapel]) {
        selMapel.value = prevMapel;
      }
      onSavedBankMapelChange(true);
    }

    function onSavedBankMapelChange(skipLoad) {
      const mapel = document.getElementById("savedSelMapel").value;
      const selPaket = document.getElementById("savedSelPaket");
      const prevPaket = selPaket.value;
      const info = (teacherData.catalog || {})[mapel];
      if (!info || !info.paketList || info.paketList.length === 0) {
        selPaket.innerHTML = `<option value="">Semua Paket (0 soal)</option>`;
        if (!skipLoad) loadSavedQuestionsFromDb();
        return;
      }
      const totalAll = info.paketList.reduce((acc, k) => acc + ((info.countByPaket || {})[k] || 0), 0);
      selPaket.innerHTML = `<option value="">Semua Paket (${totalAll} soal)</option>` +
        info.paketList.map(k => `<option value="${esc(k)}">${esc(k)} (${(info.countByPaket || {})[k] || 0} soal)</option>`).join("");
      if (prevPaket && info.paketList.includes(prevPaket)) {
        selPaket.value = prevPaket;
      }
      if (!skipLoad) loadSavedQuestionsFromDb();
    }

    async function loadSavedQuestionsFromDb() {
      const selMapel = document.getElementById("savedSelMapel");
      if (!selMapel || !selMapel.value) populateSavedBankFilters();
      const mapel = document.getElementById("savedSelMapel").value;
      const kodePaket = document.getElementById("savedSelPaket").value;
      const container = document.getElementById("savedDbListContainer");

      if (!mapel) {
        container.innerHTML = `<div style="padding:16px; text-align:center; color:#64748b;">Pilih mata pelajaran terlebih dahulu.</div>`;
        return;
      }

      const btn = document.getElementById("btnReloadSavedDb");
      if (btn) { btn.disabled = true; btn.textContent = "Memuat..."; }
      container.innerHTML = `<div style="padding:20px; text-align:center; color:#64748b;">Mengambil soal tersimpan dari server...</div>`;

      try {
        const res = await apiPost({
          action: "teacher_get_questions",
          password: teacherData.password,
          mapel: mapel,
          kode_paket: kodePaket
        });

        if (!res.ok) {
          container.innerHTML = `<div class="alert-box alert-err">${esc(res.error || "Gagal memuat soal.")}</div>`;
          return;
        }

        savedDbQuestions = res.questions || [];
        const badge = document.getElementById("badgeSavedDbCount");
        if (badge) badge.textContent = savedDbQuestions.length;
        renderSavedQuestionsList();
      } catch (err) {
        container.innerHTML = `<div class="alert-box alert-err">Gagal terhubung: ${esc(err.message)}</div>`;
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = "↻ Muat Ulang"; }
      }
    }

    function renderSavedQuestionsList() {
      const container = document.getElementById("savedDbListContainer");
      const query = (document.getElementById("savedDbSearch").value || "").trim().toLowerCase();

      const filtered = savedDbQuestions.filter(q => {
        if (!query) return true;
        return String(q.no).includes(query) ||
               (q.pertanyaan || "").toLowerCase().includes(query) ||
               (q.kode_paket || "").toLowerCase().includes(query) ||
               (q.teks_stimulus || "").toLowerCase().includes(query);
      });

      if (savedDbQuestions.length === 0) {
        container.innerHTML = `<div style="padding:22px; text-align:center; color:#64748b; background:#f8fafc; border-radius:12px;">Belum ada soal tersimpan pada pilihan ini.</div>`;
        return;
      }
      if (filtered.length === 0) {
        container.innerHTML = `<div style="padding:18px; text-align:center; color:#64748b;">Tidak ada soal yang cocok dengan kata pencarian.</div>`;
        return;
      }

      container.innerHTML = filtered.map((q, fIdx) => {
        const realIdx = savedDbQuestions.indexOf(q);
        const tipe = (q.tipe_soal || "PG").toUpperCase();
        const grupBadge = q.id_grup ? `<span class="st-badge alert">${esc(q.id_grup)}</span>` : "";
        const imgBadge = q.gambar_soal ? `<span class="st-badge done">Ada Gambar</span>` : "";

        const stimMini = q.teks_stimulus
          ? `<div style="font-size:11.5px; color:#1e3a8a; background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; padding:6px 10px; margin-bottom:8px;">
               <strong>Stimulus:</strong> ${esc(q.teks_stimulus.slice(0, 120))}${q.teks_stimulus.length > 120 ? "..." : ""}
             </div>`
          : "";

        const imgThumb = q.gambar_soal
          ? `<div style="margin-bottom:8px;">
               <img src="${esc(q.gambar_soal)}" alt="Gambar No ${q.no}" style="max-height:95px; border-radius:6px; border:1px solid #cbd5e1; cursor:zoom-in;" onclick="openZoomImage(this.src)" onerror="applyDriveImgFallback(this)" />
             </div>`
          : "";

        const opts = ["A", "B", "C", "D"].map(k => {
          const txt = q["opsi_" + k.toLowerCase()] || "";
          if (!txt) return "";
          let isCorrect = false;
          if (tipe === "MCMA") {
            isCorrect = parseLetterListClient(q.kunci).includes(k);
          } else if (tipe === "KATEGORI") {
            const kMap = parseCategoryMapClient(q.kunci);
            isCorrect = Boolean(kMap[k]);
            const catVal = kMap[k] ? ` &rarr; <strong>${esc(kMap[k])}</strong>` : "";
            return `<div class="db-opt-pill correct"><strong>${k}.</strong> ${renderMathHtml(txt)}${catVal}</div>`;
          } else {
            isCorrect = String(q.kunci || "").toUpperCase() === k;
          }
          return `<div class="db-opt-pill ${isCorrect ? "correct" : ""}"><strong>${k}.</strong> ${renderMathHtml(txt)}</div>`;
        }).join("");

        return `
          <div class="db-q-card">
            <div class="db-q-header">
              <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                <span style="background:#1e3a8a; color:#fff; font-size:11.5px; font-weight:700; padding:3px 10px; border-radius:7px;">
                  ${esc(q.kode_paket)} • No. ${q.no}
                </span>
                <span class="st-badge working">${esc(tipe)}</span>
                ${grupBadge}
                ${imgBadge}
              </div>

              <div class="db-q-actions">
                <button type="button" class="btn-mini-link" style="color:#0d6efd; border-color:#93c5fd;" onclick="openStudentViewModal(savedDbQuestions, ${realIdx})">
                  👁 Tampilan Siswa
                </button>
                <button type="button" class="btn-mini-link" style="color:#15803d; border-color:#86efac; background:#f0fdf4;" onclick="openEditSavedModal(${realIdx})">
                  ✎ Edit Soal
                </button>
                <button type="button" class="btn-mini-link" style="color:#dc2626; border-color:#fecaca;" onclick="deleteSavedDbQuestion(${realIdx})">
                  Hapus
                </button>
              </div>
            </div>

            ${stimMini}
            <div class="db-q-body">${renderMathHtml(q.pertanyaan)}</div>
            ${imgThumb}
            <div class="db-opts-summary">${opts}</div>
          </div>
        `;
      }).join("");
    }

    function openEditSavedModal(idx) {
      const orig = savedDbQuestions[idx];
      if (!orig) return;

      const cats = (orig.label_kategori || "Benar|Salah").split("|");
      const l1 = (cats[0] || "Benar").trim();
      const l2 = (cats[1] || "Salah").trim();
      const presetList = ["Benar|Salah", "Sesuai|Tidak Sesuai", "Setuju|Tidak Setuju", "Ya|Tidak"];
      const matchedPreset = presetList.includes(`${l1}|${l2}`) ? `${l1}|${l2}` : "CUSTOM";

      editingDbItem = {
        row_number: orig.row_number,
        kode_paket: orig.kode_paket,
        no: orig.no,
        pertanyaan: orig.pertanyaan || "",
        gambar_soal: orig.gambar_soal || "",
        opsi_a: orig.opsi_a || "",
        opsi_b: orig.opsi_b || "",
        opsi_c: orig.opsi_c || "",
        opsi_d: orig.opsi_d || "",
        gambar_a: orig.gambar_a || "",
        gambar_b: orig.gambar_b || "",
        gambar_c: orig.gambar_c || "",
        gambar_d: orig.gambar_d || "",
        tipe_soal: normalizeTipeClient(orig.tipe_soal),
        kunci_pg: normalizeTipeClient(orig.tipe_soal) === "PG" ? String(orig.kunci || "").toUpperCase() : "",
        kunci_mcma: normalizeTipeClient(orig.tipe_soal) === "MCMA" ? parseLetterListClient(orig.kunci) : [],
        cat_preset: matchedPreset,
        cat_label1: l1,
        cat_label2: l2,
        kunci_cat: normalizeTipeClient(orig.tipe_soal) === "KATEGORI" ? parseCategoryMapClient(orig.kunci) : { A: "", B: "", C: "", D: "" },
        bobot: orig.bobot || 1,
        id_grup: orig.id_grup || "",
        teks_stimulus: orig.teks_stimulus || ""
      };

      document.getElementById("editDbModalTitle").textContent = `Edit Soal ${orig.kode_paket} — Nomor ${orig.no}`;
      renderEditSavedModalBody();
      document.getElementById("editSavedModal").classList.remove("hidden");
    }

    function normalizeTipeClient(t) {
      const u = String(t || "").toUpperCase();
      if (u === "MCMA") return "MCMA";
      if (u === "KATEGORI") return "KATEGORI";
      return "PG";
    }

    function closeEditSavedModal() {
      document.getElementById("editSavedModal").classList.add("hidden");
      editingDbItem = null;
    }

    function renderEditSavedModalBody() {
      const item = editingDbItem;
      if (!item) return;
      const body = document.getElementById("editDbModalBody");
      const letters = ["A", "B", "C", "D"];

      const groupStimHtml = item.id_grup
        ? `<div class="class-checklist-shell" style="background:#fffbeb; border-color:#fde68a; margin-bottom:14px;">
             <label class="t-field-label" style="color:#92400e;">Teks Stimulus Bersama (${esc(item.id_grup)}) — Otomatis sinkron ke seluruh soal dalam grup ini</label>
             <textarea class="preview-q-textarea" style="min-height:95px;" oninput="editingDbItem.teks_stimulus = this.value">${esc(item.teks_stimulus)}</textarea>
           </div>`
        : "";

      const imgSectionHtml = item.gambar_soal
        ? `<div class="preview-img-strip">
             <img src="${esc(item.gambar_soal)}" alt="Gambar Soal" onerror="applyDriveImgFallback(this)" />
             <div style="display:flex; flex-direction:column; gap:6px;">
               <span style="font-size:11.5px; color:#334155; font-weight:600;">Gambar terpasang (${formatDataUrlKb(item.gambar_soal)})</span>
               <div style="display:flex; gap:6px;">
                 <button type="button" class="btn-mini-link" onclick="pickEditDbImage('gambar_soal')">Ganti Gambar</button>
                 <button type="button" class="btn-mini-link" style="color:#dc2626;" onclick="editingDbItem.gambar_soal=''; renderEditSavedModalBody();">Hapus Gambar</button>
               </div>
             </div>
           </div>`
        : `<div style="margin-bottom:12px;">
             <button type="button" class="btn-mini-link" onclick="pickEditDbImage('gambar_soal')">+ Tambah Gambar Soal (Auto-Upload Drive)</button>
           </div>`;

      let optsHtml = "";
      if (item.tipe_soal === "PG") {
        optsHtml = `
          <div class="preview-opts-grid">
            ${letters.map(l => {
              const fText = "opsi_" + l.toLowerCase();
              const isKey = item.kunci_pg === l;
              return `
                <div class="preview-opt-item ${isKey ? "is-key" : ""}">
                  <button type="button" class="key-pill-radio" onclick="editingDbItem.kunci_pg='${l}'; renderEditSavedModalBody();">${l}</button>
                  <input type="text" class="preview-opt-input" value="${esc(item[fText])}" placeholder="Pilihan ${l}..." oninput="editingDbItem['${fText}']=this.value" />
                </div>
              `;
            }).join("")}
          </div>
        `;
      } else if (item.tipe_soal === "MCMA") {
        optsHtml = `
          <div class="preview-opts-grid">
            ${letters.map(l => {
              const fText = "opsi_" + l.toLowerCase();
              const isKey = item.kunci_mcma.includes(l);
              return `
                <div class="preview-opt-item ${isKey ? "is-key" : ""}">
                  <button type="button" class="key-pill-radio" onclick="toggleEditDbMcma('${l}')">${isKey ? "✓" : l}</button>
                  <input type="text" class="preview-opt-input" value="${esc(item[fText])}" placeholder="Opsi ${l}..." oninput="editingDbItem['${fText}']=this.value" />
                </div>
              `;
            }).join("")}
          </div>
        `;
      } else {
        const l1 = item.cat_label1 || "Benar";
        const l2 = item.cat_label2 || "Salah";
        optsHtml = `
          <div style="margin-bottom:8px;">
            <label class="t-field-label">Pasangan Label Kategori</label>
            <select class="t-select" style="padding:8px 11px;" onchange="changeEditDbCatPreset(this.value)">
              <option value="Benar|Salah" ${item.cat_preset === "Benar|Salah" ? "selected" : ""}>Benar | Salah</option>
              <option value="Sesuai|Tidak Sesuai" ${item.cat_preset === "Sesuai|Tidak Sesuai" ? "selected" : ""}>Sesuai | Tidak Sesuai</option>
              <option value="Setuju|Tidak Setuju" ${item.cat_preset === "Setuju|Tidak Setuju" ? "selected" : ""}>Setuju | Tidak Setuju</option>
              <option value="Ya|Tidak" ${item.cat_preset === "Ya|Tidak" ? "selected" : ""}>Ya | Tidak</option>
              <option value="CUSTOM" ${item.cat_preset === "CUSTOM" ? "selected" : ""}>Custom (${esc(l1)} | ${esc(l2)})</option>
            </select>
          </div>
          <div style="display:flex; flex-direction:column; gap:7px;">
            ${letters.map(l => {
              const fText = "opsi_" + l.toLowerCase();
              const chosen = item.kunci_cat[l] || "";
              return `
                <div class="preview-opt-item ${chosen ? "is-key" : ""}" style="justify-content:space-between;">
                  <span style="font-weight:800; font-size:12px; width:20px;">${l}.</span>
                  <input type="text" class="preview-opt-input" value="${esc(item[fText])}" placeholder="Pernyataan ${l}..." oninput="editingDbItem['${fText}']=this.value" />
                  <div class="cat-toggle-pair">
                    <button type="button" class="cat-toggle-btn ${chosen === l1 ? "selected-1" : ""}" onclick="editingDbItem.kunci_cat['${l}']='${esc(l1)}'; renderEditSavedModalBody();">${esc(l1)}</button>
                    <button type="button" class="cat-toggle-btn ${chosen === l2 ? "selected-2" : ""}" onclick="editingDbItem.kunci_cat['${l}']='${esc(l2)}'; renderEditSavedModalBody();">${esc(l2)}</button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      }

      body.innerHTML = `
        <div class="grid-2" style="margin-bottom:12px;">
          <div>
            <label class="t-field-label">Bentuk Jawaban</label>
            <select class="t-select" onchange="editingDbItem.tipe_soal=this.value; renderEditSavedModalBody();">
              <option value="PG" ${item.tipe_soal === "PG" ? "selected" : ""}>Pilihan Ganda (PG)</option>
              <option value="MCMA" ${item.tipe_soal === "MCMA" ? "selected" : ""}>PG Kompleks (MCMA)</option>
              <option value="KATEGORI" ${item.tipe_soal === "KATEGORI" ? "selected" : ""}>PG Kompleks Kategori</option>
            </select>
          </div>
          <div>
            <label class="t-field-label">Bobot Soal</label>
            <input type="number" class="t-input" value="${item.bobot}" min="1" max="100" onchange="editingDbItem.bobot=Math.max(1, Number(this.value)||1)" />
          </div>
        </div>

        ${groupStimHtml}

        <div style="margin-bottom:10px;">
          <label class="t-field-label">Teks Pertanyaan</label>
          <textarea class="preview-q-textarea" oninput="editingDbItem.pertanyaan=this.value; document.getElementById('editDbMathPrev').innerHTML=renderMathHtml(this.value);">${esc(item.pertanyaan)}</textarea>
          <div class="math-live-preview">
            <span style="font-size:10.5px; font-weight:700; color:#1d4ed8;">Pratinjau Tampilan Matematika: </span>
            <span id="editDbMathPrev">${renderMathHtml(item.pertanyaan)}</span>
          </div>
        </div>

        ${imgSectionHtml}
        ${optsHtml}
      `;
    }

    function toggleEditDbMcma(letter) {
      if (!editingDbItem) return;
      const pos = editingDbItem.kunci_mcma.indexOf(letter);
      if (pos !== -1) editingDbItem.kunci_mcma.splice(pos, 1);
      else editingDbItem.kunci_mcma.push(letter);
      editingDbItem.kunci_mcma = ["A", "B", "C", "D"].filter(l => editingDbItem.kunci_mcma.includes(l));
      renderEditSavedModalBody();
    }

    function changeEditDbCatPreset(val) {
      if (!editingDbItem) return;
      editingDbItem.cat_preset = val;
      if (val !== "CUSTOM") {
        const parts = val.split("|");
        editingDbItem.cat_label1 = parts[0] || "Benar";
        editingDbItem.cat_label2 = parts[1] || "Salah";
        editingDbItem.kunci_cat = { A: "", B: "", C: "", D: "" };
      }
      renderEditSavedModalBody();
    }

    function pickEditDbImage(fieldName) {
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = "image/*";
      picker.onchange = () => {
        const file = picker.files && picker.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async e => {
          editingDbItem[fieldName] = await compressDataUrlImage(e.target.result, 1280, 0.85);
          renderEditSavedModalBody();
        };
        reader.readAsDataURL(file);
      };
      picker.click();
    }

    function previewEditedDbQuestionAsStudent() {
      if (!editingDbItem) return;
      openStudentViewModal([{
        pertanyaan: editingDbItem.pertanyaan,
        gambar_soal: editingDbItem.gambar_soal,
        opsi_a: editingDbItem.opsi_a,
        opsi_b: editingDbItem.opsi_b,
        opsi_c: editingDbItem.opsi_c,
        opsi_d: editingDbItem.opsi_d,
        gambar_a: editingDbItem.gambar_a,
        gambar_b: editingDbItem.gambar_b,
        gambar_c: editingDbItem.gambar_c,
        gambar_d: editingDbItem.gambar_d,
        tipe_soal: editingDbItem.tipe_soal,
        label_kategori: `${editingDbItem.cat_label1 || "Benar"}|${editingDbItem.cat_label2 || "Salah"}`,
        teks_stimulus: editingDbItem.teks_stimulus
      }], 0);
    }

    async function saveEditedDbQuestion() {
      if (!editingDbItem) return;
      const mapel = document.getElementById("savedSelMapel").value;
      const item = editingDbItem;

      let finalKunci = "";
      let finalCatLabel = "";

      if (item.tipe_soal === "PG") {
        const filled = ["A", "B", "C", "D"].filter(k => item["opsi_" + k.toLowerCase()].trim() !== "");
        if (filled.length < 2 || !item.kunci_pg || !filled.includes(item.kunci_pg)) {
          alert("Pastikan minimal 2 pilihan terisi dan kunci jawaban sudah dipilih.");
          return;
        }
        finalKunci = item.kunci_pg;
      } else if (item.tipe_soal === "MCMA") {
        if (item.kunci_mcma.length === 0) {
          alert("Centang minimal 1 kunci jawaban MCMA.");
          return;
        }
        finalKunci = item.kunci_mcma.join(", ");
      } else {
        const l1 = (item.cat_label1 || "Benar").trim();
        const l2 = (item.cat_label2 || "Salah").trim();
        finalCatLabel = `${l1}|${l2}`;
        const filled = ["A", "B", "C", "D"].filter(k => item["opsi_" + k.toLowerCase()].trim() !== "");
        if (filled.length < 1) {
          alert("Isi minimal 1 pernyataan.");
          return;
        }
        for (const k of filled) {
          if (!item.kunci_cat[k]) {
            alert(`Pilih kunci (${l1} atau ${l2}) untuk Pernyataan ${k}.`);
            return;
          }
        }
        finalKunci = filled.map(k => `${k}=${item.kunci_cat[k]}`).join(", ");
      }

      const btn = document.getElementById("btnSaveEditedDb");
      btn.disabled = true;
      btn.textContent = "Menyimpan...";

      try {
        const res = await apiPost({
          action: "teacher_update_question",
          password: teacherData.password,
          mapel: mapel,
          row_number: item.row_number,
          question: {
            kode_paket: item.kode_paket,
            no: item.no,
            pertanyaan: item.pertanyaan,
            gambar_soal: item.gambar_soal,
            opsi_a: item.opsi_a,
            opsi_b: item.opsi_b,
            opsi_c: item.opsi_c,
            opsi_d: item.opsi_d,
            kunci: finalKunci,
            bobot: item.bobot,
            gambar_a: item.gambar_a,
            gambar_b: item.gambar_b,
            gambar_c: item.gambar_c,
            gambar_d: item.gambar_d,
            tipe_soal: item.tipe_soal,
            label_kategori: finalCatLabel,
            id_grup: item.id_grup,
            teks_stimulus: item.teks_stimulus
          }
        });

        if (!res.ok) {
          alert(res.error || "Gagal menyimpan perubahan soal.");
          return;
        }

        // Update item in memory immediately so UI changes right away
        const memIdx = savedDbQuestions.findIndex(x => x.row_number === item.row_number);
        if (memIdx !== -1) {
          savedDbQuestions[memIdx] = Object.assign({}, savedDbQuestions[memIdx], {
            kode_paket: item.kode_paket,
            no: item.no,
            pertanyaan: item.pertanyaan,
            gambar_soal: item.gambar_soal,
            opsi_a: item.opsi_a,
            opsi_b: item.opsi_b,
            opsi_c: item.opsi_c,
            opsi_d: item.opsi_d,
            kunci: finalKunci,
            bobot: item.bobot,
            gambar_a: item.gambar_a,
            gambar_b: item.gambar_b,
            gambar_c: item.gambar_c,
            gambar_d: item.gambar_d,
            tipe_soal: item.tipe_soal,
            label_kategori: finalCatLabel,
            id_grup: item.id_grup,
            teks_stimulus: item.teks_stimulus
          });
        }

        const searchEl = document.getElementById("savedDbSearch");
        if (searchEl) searchEl.value = "";

        teacherData = Object.assign({ password: teacherData.password }, res);
        closeEditSavedModal();
        renderTeacherUI();
        populateImportMapelSelect(mapel);

        const prevSavedPaket = document.getElementById("savedSelPaket") ? document.getElementById("savedSelPaket").value : "";
        const savedSelM = document.getElementById("savedSelMapel");
        if (savedSelM && mapel) savedSelM.value = mapel;
        populateSavedBankFilters();
        if (prevSavedPaket) {
          const selP = document.getElementById("savedSelPaket");
          if (selP && Array.from(selP.options).some(o => o.value === prevSavedPaket)) {
            selP.value = prevSavedPaket;
          }
        }
        renderSavedQuestionsList();
        await loadSavedQuestionsFromDb();
        showTToast(`Soal ${item.kode_paket} No. ${item.no} berhasil diperbarui.`);
      } catch (err) {
        alert("Gagal menyimpan perubahan: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Simpan Perubahan";
      }
    }

    async function deleteSavedDbQuestion(idx) {
      const q = savedDbQuestions[idx];
      if (!q) return;
      if (!confirm(`Yakin ingin menghapus Soal ${q.kode_paket} No. ${q.no} dari database?\nNomor soal berikutnya akan otomatis dirapikan.`)) return;

      const mapel = document.getElementById("savedSelMapel").value;
      try {
        const res = await apiPost({
          action: "teacher_delete_question",
          password: teacherData.password,
          mapel: mapel,
          row_number: q.row_number
        });
        if (!res.ok) {
          alert(res.error || "Gagal menghapus soal.");
          return;
        }
        teacherData = Object.assign({ password: teacherData.password }, res);
        renderTeacherUI();
        populateImportMapelSelect(mapel);
        await loadSavedQuestionsFromDb();
        showTToast(`Soal ${q.kode_paket} No. ${q.no} berhasil dihapus.`);
      } catch (err) {
        alert("Gangguan saat menghapus soal: " + err.message);
      }
    }

    function hasMathNotation(str) {
      const s = String(str || "");
      return /(?<![\d\/])\d+\/\d+(?![\d\/])/.test(s) ||
             /\\frac\{/.test(s) ||
             /\^\{?[0-9a-zA-Z+\-]+\}?/.test(s) ||
             /\b(?:cm|m|km|dm|mm)[23]\b/.test(s) ||
             /√/.test(s) ||
             /\\sqrt\{/.test(s) ||
             /\*\*.+?\*\*/.test(s) ||
             /(?<!\*)\*(?!\*).+?(?<!\*)\*(?!\*)/.test(s) ||
             /__.+?__/.test(s) ||
             /\n\s*\n/.test(s);
    }

    /**
     * Mengubah penulisan matematika standar guru menjadi tampilan visual Pusmendik:
     * - Pecahan biasa (1/2, 11/30) & campuran (1 3/4) -> pecahan bertingkat vertikal
     * - Pangkat / kuadrat (x^2, 5^2, 10^3, cm^2, cm2, 2^{10}) -> superscript
     * - Akar kuadrat (√144, √(144), \sqrt{144}) -> simbol akar dengan garis atas
     * Aman dari XSS karena teks di-escape HTML terlebih dahulu.
     */
    function renderMathHtml(rawStr) {
      let s = esc(rawStr);
      if (!s) return "";

      // 1. LaTeX-style \frac{pembilang}{penyebut}
      s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num, den) => {
        return `<span class="math-frac"><span class="math-num">${num}</span><span class="math-den">${den}</span></span>`;
      });

      // 2. Pecahan campuran: "1 3/4" -> bilangan bulat + pecahan bertingkat
      s = s.replace(/(?<![\d\/])\b(\d+)\s+(\d+)\/(\d+)\b(?![\d\/])/g, (_, whole, num, den) => {
        return `<span class="math-mixed"><span class="math-whole">${whole}</span><span class="math-frac"><span class="math-num">${num}</span><span class="math-den">${den}</span></span></span>`;
      });

      // 3. Pecahan biasa: "1/2", "11/30" (mengabaikan tanggal seperti 17/08/2026)
      s = s.replace(/(?<![\d\/])\b(\d+)\/(\d+)\b(?![\d\/])/g, (_, num, den) => {
        return `<span class="math-frac"><span class="math-num">${num}</span><span class="math-den">${den}</span></span>`;
      });

      // 4. Pangkat dengan kurung kurawal: "2^{10}", "(a+b)^{2}"
      s = s.replace(/\^\{([^{}]+)\}/g, (_, exp) => `<sup>${exp}</sup>`);

      // 5. Pangkat langsung: "x^2", "5^2", "10^3", "cm^2", "m^3"
      s = s.replace(/\^([0-9a-zA-Z+\-]+)/g, (_, exp) => `<sup>${exp}</sup>`);

      // 6. Singkatan satuan luas/volume: "cm2", "m2", "km2", "cm3", "m3"
      s = s.replace(/\b(km|hm|dam|dm|cm|mm|m)([23])\b/g, (_, unit, pwr) => `${unit}<sup>${pwr}</sup>`);

      // 7. Akar kuadrat: "\sqrt{144}", "√(144)", "√144"
      s = s.replace(/\\sqrt\{([^{}]+)\}/g, (_, val) => `<span class="math-sqrt"><span class="math-radic">√</span><span class="math-radicand">${val}</span></span>`);
      s = s.replace(/√\(([^()]+)\)/g, (_, val) => `<span class="math-sqrt"><span class="math-radic">√</span><span class="math-radicand">${val}</span></span>`);
      s = s.replace(/√(\d+(?:[.,]\d+)?)/g, (_, val) => `<span class="math-sqrt"><span class="math-radic">√</span><span class="math-radicand">${val}</span></span>`);

      // 8. Format teks esensial: Bold (**...**), Underline (__...__), Italic (*...*)
      s = s.replace(/\*\*([^\n*]+?)\*\*/g, (_, bTxt) => `<strong>${bTxt}</strong>`);
      s = s.replace(/__([^\n_]+?)__/g, (_, uTxt) => `<span style="text-decoration:underline;">${uTxt}</span>`);
      s = s.replace(/(?<!\*)\*([^\n*]+?)\*(?!\*)/g, (_, iTxt) => `<em>${iTxt}</em>`);

      return s;
    }

    function onSubQQuestionInput(idx, val) {
      updateSubQField(idx, "pertanyaan", val);
      const wrap = document.getElementById("subQMathPreview_" + idx);
      const body = document.getElementById("subQMathPreviewBody_" + idx);
      if (!wrap || !body) return;
      if (hasMathNotation(val)) {
        body.innerHTML = renderMathHtml(val);
        wrap.classList.remove("hidden");
      } else {
        wrap.classList.add("hidden");
      }
    }


    function wrapSubQFormat(idx, prefix, suffix) {
      const ta = document.getElementById("subQTextarea_" + idx);
      if (!ta || !builderSubQuestions[idx]) return;
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || 0;
      const current = ta.value || "";
      const selected = current.slice(start, end);
      const inserted = prefix + selected + suffix;
      const nextVal = current.slice(0, start) + inserted + current.slice(end);
      ta.value = nextVal;
      ta.focus();
      const newCursor = start + inserted.length;
      ta.setSelectionRange(newCursor, newCursor);
      onSubQQuestionInput(idx, nextVal);
    }

    function wrapGroupStimFormat(prefix, suffix) {
      const ta = document.getElementById("grpStimulusText");
      if (!ta) return;
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || 0;
      const current = ta.value || "";
      const selected = current.slice(start, end);
      const inserted = prefix + selected + suffix;
      const nextVal = current.slice(0, start) + inserted + current.slice(end);
      ta.value = nextVal;
      ta.focus();
      const newCursor = start + inserted.length;
      ta.setSelectionRange(newCursor, newCursor);
    }

    function insertMathSnippet(idx, snippet) {
      const ta = document.getElementById("subQTextarea_" + idx);
      if (!ta || !builderSubQuestions[idx]) return;
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || 0;
      const current = ta.value || "";
      const nextVal = current.slice(0, start) + snippet + current.slice(end);
      ta.value = nextVal;
      ta.focus();
      const cursorPos = start + snippet.length;
      ta.setSelectionRange(cursorPos, cursorPos);
      onSubQQuestionInput(idx, nextVal);
    }

    /* ========================================================================
       EXPORT SOAL TERSIMPAN KE PDF (SUBFOLDER EXPORT_PDF_SIMULASI_TKA)
       ======================================================================== */
    async function exportSavedQuestionsToPdf(includeKey) {
      if (!savedDbQuestions || savedDbQuestions.length === 0) {
        alert("Tidak ada soal tersimpan untuk di-export.");
        return;
      }

      const mapel = document.getElementById("savedSelMapel").value;
      const kodePaket = document.getElementById("savedSelPaket").value;
      const showAllPkg = !kodePaket;
      const btnWithKey = document.getElementById("btnExportPdfWithKey");
      const btnNoKey = document.getElementById("btnExportPdfNoKey");
      const banner = document.getElementById("gdocExportResultBanner");

      btnWithKey.disabled = true;
      btnNoKey.disabled = true;
      banner.classList.add("hidden");

      const activeBtn = includeKey ? btnWithKey : btnNoKey;
      const origLabel = activeBtn.textContent;
      activeBtn.textContent = "Membuat PDF...";

      try {
        const res = await apiPost({
          action: "teacher_export_google_doc",
          password: teacherData.password,
          mapel: mapel,
          kode_paket: kodePaket,
          all_packages: showAllPkg,
          include_key: !!includeKey
        });

        if (!res.ok) {
          alert(res.error || "Gagal membuat PDF.");
          return;
        }

        banner.innerHTML = `
          <div>
            <strong>PDF Siap (${res.count} soal):</strong> ${esc(res.file_name)}
            <div style="font-size:11px; color:#15803d; margin-top:2px;">Tersimpan di subfolder Drive: ${esc(res.subfolder_name || "Export_PDF_Simulasi_TKA")}</div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <a href="${esc(res.download_url)}" target="_blank" rel="noopener" class="btn-token-refresh" style="background:#15803d; text-decoration:none;">
              ⬇ Unduh PDF
            </a>
            <a href="${esc(res.pdf_url)}" target="_blank" rel="noopener" class="btn-token-refresh" style="text-decoration:none;">
              Lihat PDF ↗
            </a>
          </div>
        `;
        banner.classList.remove("hidden");
        window.open(res.pdf_url, "_blank", "noopener");
      } catch (err) {
        alert("Gagal export PDF: " + err.message);
      } finally {
        btnWithKey.disabled = false;
        btnNoKey.disabled = false;
        activeBtn.textContent = origLabel;
      }
    }

    /* ========================================================================
       KONFIGURASI RENTANG PREDIKAT CAPAIAN (KONTROL PENUH TANPA UBAH BACKEND)
       ======================================================================== */
    const DEFAULT_PREDICATE_THRESHOLDS = {
      istimewa: 95.00,
      baik: 76.67,
      memadai: 50.00
    };
    let activePredicateThresholds = Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS);

    function getPredicateThresholds() {
      if (teacherData && teacherData.predicates) {
        return Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS, teacherData.predicates);
      }
      if (initData && initData.predicates) {
        return Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS, initData.predicates);
      }
      return Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS, activePredicateThresholds);
    }

    function getPredicateInfo(scoreVal) {
      const n = Number(scoreVal) || 0;
      const t = getPredicateThresholds();
      if (n >= t.istimewa) return { label: "Istimewa", cssKey: "istimewa" };
      if (n >= t.baik) return { label: "Baik", cssKey: "baik" };
      if (n >= t.memadai) return { label: "Memadai", cssKey: "memadai" };
      return { label: "Kurang", cssKey: "kurang" };
    }

    function renderPredicateBadgeHtml(scoreVal) {
      const info = getPredicateInfo(scoreVal);
      return `<span class="pred-badge ${info.cssKey}">${esc(info.label)}</span>`;
    }

    function togglePredicateConfigBox() {
      const box = document.getElementById("predicateConfigBox");
      if (!box) return;
      const willOpen = box.classList.contains("hidden");
      box.classList.toggle("hidden", !willOpen);
      if (willOpen) {
        const t = getPredicateThresholds();
        document.getElementById("cfgMinIstimewa").value = t.istimewa;
        document.getElementById("cfgMinBaik").value = t.baik;
        document.getElementById("cfgMinMemadai").value = t.memadai;
      }
    }

    async function savePredicateThresholdsFromUI() {
      const ist = Number(document.getElementById("cfgMinIstimewa").value);
      const bik = Number(document.getElementById("cfgMinBaik").value);
      const mem = Number(document.getElementById("cfgMinMemadai").value);
      if ([ist, bik, mem].some(v => isNaN(v) || v < 0 || v > 100)) {
        alert("Masukkan angka rentang nilai antara 0 sampai 100.");
        return;
      }
      if (!(ist >= bik && bik >= mem)) {
        alert("Urutan batas harus menurun: batas Istimewa ≥ batas Baik ≥ batas Memadai.");
        return;
      }
      try {
        const res = await apiPost({
          action: "teacher_save_predicates",
          password: teacherData.password,
          istimewa: ist,
          baik: bik,
          memadai: mem
        });
        if (!res.ok) {
          alert(res.error || "Gagal menyimpan rentang predikat.");
          return;
        }
        activePredicateThresholds = Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS, res.predicates || { istimewa: ist, baik: bik, memadai: mem });
        teacherData.predicates = Object.assign({}, activePredicateThresholds);
        initData.predicates = Object.assign({}, activePredicateThresholds);
        renderTResults();
        showTToast(`Rentang predikat paten disimpan untuk semua guru (Istimewa ≥ ${ist}, Baik ≥ ${bik}, Memadai ≥ ${mem}).`);
      } catch (err) {
        alert("Gagal menyimpan rentang predikat: " + err.message);
      }
    }

    async function resetPredicateThresholdsDefault() {
      const t = Object.assign({}, DEFAULT_PREDICATE_THRESHOLDS);
      document.getElementById("cfgMinIstimewa").value = t.istimewa;
      document.getElementById("cfgMinBaik").value = t.baik;
      document.getElementById("cfgMinMemadai").value = t.memadai;
      try {
        const res = await apiPost({
          action: "teacher_save_predicates",
          password: teacherData.password,
          istimewa: t.istimewa,
          baik: t.baik,
          memadai: t.memadai
        });
        if (res.ok && res.predicates) {
          activePredicateThresholds = Object.assign({}, res.predicates);
          teacherData.predicates = Object.assign({}, res.predicates);
          initData.predicates = Object.assign({}, res.predicates);
        }
      } catch (_) {}
      renderTResults();
      showTToast("Rentang predikat dikembalikan ke pengaturan paten awal.");
    }


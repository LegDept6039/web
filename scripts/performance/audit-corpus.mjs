// Synthetic transport corpus. Imported only by the explicit performance fixture.
export function populatePerformanceCorpus(collections, offices, now) {
  const current = collections.legislative_terms[0].id;
  const previous = collections.legislative_terms[1].id;
  const base = {
    office_id: offices.sb,
    content_scope: "legislative",
    published: true,
    is_sample: false,
    created_at: now,
    updated_at: now,
  };
  const body =
    "Synthetic public record used only for repeatable local performance measurement. ".repeat(
      24,
    );
  for (let i = 1; i <= 60; i++) {
    const term_id = i <= 20 ? current : previous;
    collections.officials.push({
      ...base,
      id: `perf-official-${i}`,
      term_id,
      name: `Performance Official ${String(i).padStart(3, "0")}`,
      role: "Council member",
      legislative_role: "SANGGUNIANG_BAYAN",
      branch: "legislative",
      description: body,
      photo_url: null,
      service_years: null,
      sort_order: i,
    });
  }
  for (let i = 1; i <= 50; i++) {
    const term_id = i <= 25 ? current : previous;
    collections.committees.push({
      ...base,
      id: `perf-committee-${i}`,
      term_id,
      name: `Performance Committee ${String(i).padStart(3, "0")}`,
      responsibility: body,
      chair: "",
      chair_id: `perf-official-${term_id === current ? 1 : 21}`,
      vice_chair_id: `perf-official-${term_id === current ? 2 : 22}`,
      member_1_id: null,
      member_2_id: null,
      member_3_id: null,
      member_4_id: null,
      master_id: null,
      sort_order: i,
    });
  }
  for (let i = 1; i <= 120; i++) {
    const term_id = i <= 60 ? current : previous;
    const year = term_id === current ? 2026 : 2024;
    const date = `${year}-${String(1 + Math.floor(((i - 1) % 60) / 5)).padStart(2, "0")}-${String(1 + ((i - 1) % 5) * 5).padStart(2, "0")}`;
    collections.sessions.push({
      ...base,
      id: `perf-session-${i}`,
      term_id,
      name: `Performance Session ${i}`,
      number: String(i),
      date,
      type: "Regular session",
      description: body,
      agenda: [],
      image: "/images/department-placeholder.svg",
      sort_order: i,
    });
  }
  for (const [table, count] of [
    ["resolutions", 1500],
    ["ordinances", 600],
  ])
    for (let i = 1; i <= count; i++) {
      const term_id = i <= Math.floor(count / 3) ? current : previous;
      const year = term_id === current ? 2026 : 2024;
      collections[table].push({
        ...base,
        id: `perf-${table}-${i}`,
        term_id,
        number: String(i).padStart(4, "0"),
        year,
        date_approved: `${year}-${String(1 + ((i - 1) % 12)).padStart(2, "0")}-15`,
        title: `Synthetic ${table === "resolutions" ? "Resolution" : "Ordinance"} ${i}: municipal records performance corpus`,
        summary: body,
        author: "",
        co_author: null,
        author_id: `perf-official-${term_id === current ? 1 + (i % 20) : 21 + (i % 40)}`,
        co_author_id:
          i % 3 === 0
            ? `perf-official-${term_id === current ? 1 + ((i + 1) % 20) : 21 + ((i + 1) % 40)}`
            : null,
        co_author_2_id: null,
        committee_id: `perf-committee-${term_id === current ? 1 : 26}`,
        session_id: null,
        approval_mode: "authored",
        status: "Approved",
        pdf_url: i % 7 === 0 ? "/documents/sample-ordinance.pdf" : null,
        archive_path: null,
        sort_order: i,
      });
    }
  for (let i = 1; i <= 90; i++) {
    collections.municipal_documents.push({
      ...base,
      id: `perf-document-${i}`,
      term_id: current,
      title: `Performance municipal document ${i}`,
      document_type: "other",
      date: "2026-06-15",
      description: body,
      category_id: null,
      session_id: null,
      file_url: null,
      deleted_at: null,
      sort_order: i,
    });
  }
  for (let i = 1; i <= 80; i++) {
    collections.news.push({
      ...base,
      office_id: offices.mho,
      content_scope: "executive",
      id: `perf-news-${i}`,
      slug: `performance-news-${i}`,
      title: `Performance municipal news ${i}`,
      category: "Municipal news",
      date: "2026-12-01",
      excerpt: body.slice(0, 160),
      content: [body],
      image: "/images/news/community.svg",
      rich_body: null,
      gallery_images: [],
      barangay_id: null,
      sort_order: i,
    });
  }
}

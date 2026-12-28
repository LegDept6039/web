"use client";
import { termDisplayName, termForDate } from "@/lib/legislative/terms";

import { useId, useState } from "react";
import { DateInput } from "./DateInput";
import { COMMITTEE_DESCRIPTION_MAX_LENGTH } from "@/lib/legislative/config";
import { documentApprovalMode } from "@/lib/legislative/approval";
import { documentNumberForEditor } from "@/lib/legislative/document-number";
import { isDocumentSessionOptional } from "@/lib/legislative/document-session-policy";
import {
  archiveDocumentPath,
  archiveFilename as savedArchiveFilename,
} from "@/lib/legislative/archive-path";
import type { Collection } from "@/lib/content/schema";
import type {
  LegislativeOptions,
  RelationOption,
} from "@/lib/legislative/config";
export function LegislativeFields({
  collection,
  row,
  options,
  archiveUploadsEnabled = false,
  onDateChange,
}: {
  collection: Collection;
  row: Record<string, unknown>;
  options: LegislativeOptions;
  archiveUploadsEnabled?: boolean;
  onDateChange?: (isoDate: string) => void;
}) {
  const [documentType, setDocumentType] = useState(
    String(row.document_type || ""),
  );
  const [committeeDescription, setCommitteeDescription] = useState(
    String(row.responsibility || ""),
  );
  const [masterId, setMasterId] = useState(String(row.master_id || ""));
  const masterName = options.masters?.find(
    (master) => master.id === masterId,
  )?.name;
  const terms = options.terms || [];
  const [manualTerm, setManualTerm] = useState(
    String(
      row.term_id ||
        (row.id ? "" : termForDate(terms, options.today || "")?.id) ||
        "",
    ),
  );
  const [recordDate, setRecordDate] = useState(
    String(row.date_approved || row.date || ""),
  );
  const [sessionId, setSessionId] = useState(String(row.session_id || ""));
  const [approvalMode, setApprovalMode] = useState(() =>
    documentApprovalMode(row.approval_mode),
  );
  const [authorId, setAuthorId] = useState(String(row.author_id || ""));
  const [coAuthorId, setCoAuthorId] = useState(String(row.co_author_id || ""));
  const [coAuthor2Id, setCoAuthor2Id] = useState(
    String(row.co_author_2_id || ""),
  );
  const archiveHelpId = useId();
  const sessionHelpId = useId();
  const sessionStatusId = useId();
  const [archiveFilename, setArchiveFilename] = useState(() =>
    savedArchiveFilename(row.archive_path),
  );
  const [archiveYear, setArchiveYear] = useState(String(row.year || ""));
  let archivePath = "";
  let archiveError = "";
  if (
    archiveFilename &&
    (collection === "ordinances" || collection === "resolutions")
  ) {
    try {
      archivePath = archiveDocumentPath(
        collection,
        Number(archiveYear),
        archiveFilename,
      );
    } catch (error) {
      archiveError =
        error instanceof Error
          ? error.message
          : "Check the PDF filename and year.";
    }
  }
  const termId =
    collection === "committees"
      ? manualTerm
      : termForDate(terms, recordDate)?.id;
  const assignedTerm = terms.find((term) => term.id === termId);
  const sessionOptional = isDocumentSessionOptional(collection, documentType);
  const matchingSessions = options.sessions.filter(
    (session) =>
      Boolean(termId) &&
      session.termId === termId &&
      session.date === recordDate,
  );
  const matchedSessionId =
    sessionOptional &&
    matchingSessions.some((session) => session.id === sessionId)
      ? sessionId
      : "";
  const authors = options.officials.filter(
    (official) => official.legislativeRole === "SANGGUNIANG_BAYAN",
  );
  const currentAuthors = authors.filter(
    (official) => Boolean(termId) && official.termId === termId,
  );
  const currentAuthorId = currentAuthors.some((o) => o.id === authorId)
    ? authorId
    : "";
  const currentCoAuthorId = currentAuthors.some((o) => o.id === coAuthorId)
    ? coAuthorId
    : "";
  const currentCoAuthor2Id = currentAuthors.some((o) => o.id === coAuthor2Id)
    ? coAuthor2Id
    : "";
  const clearAuthors = () => {
    setAuthorId("");
    setCoAuthorId("");
    setCoAuthor2Id("");
  };
  const authorSelect = (
    name: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    unavailable: string[],
    required = false,
  ) => (
    <label>
      {label}
      {!required && " (optional)"}
      <select
        aria-label={label}
        name={name}
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{required ? "Select..." : "N/A"}</option>
        {currentAuthors.map((official) => (
          <option
            key={official.id}
            value={official.id}
            disabled={
              unavailable.includes(official.id) ||
              (name === "co_author_2_id" && !currentCoAuthorId)
            }
          >
            {official.name}
          </option>
        ))}
      </select>
      {name === "co_author_2_id" && (
        <span className="staff-note">
          Select the first co-author before adding a second. Each person must be
          different.
        </span>
      )}
    </label>
  );
  const sessionNotice = (
    <p
      id={sessionStatusId}
      className="staff-derived-value"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {!recordDate
        ? "Enter the document date to check for saved sessions."
        : !termId
          ? "Choose a date covered by a Legislative Term to check for saved sessions."
          : matchingSessions.length === 1
            ? sessionOptional
              ? `${matchingSessions[0].name} is already saved for this date. You may link it or leave the document unlinked.`
              : `${matchingSessions[0].name} is already saved for this date.`
            : matchingSessions.length > 1
              ? sessionOptional
                ? `${matchingSessions.length} sessions are already saved for this date. You may choose one or leave the document unlinked.`
                : `${matchingSessions.length} sessions are already saved for this date.`
              : "No session is saved for this date. You can save this document without a session link."}
    </p>
  );
  const sessionControl = (
    <>
      <label>
        Session (optional)
        <select
          name="session_id"
          aria-label="Session"
          aria-describedby={`${sessionHelpId} ${sessionStatusId}`}
          value={matchedSessionId}
          onChange={(event) => setSessionId(event.target.value)}
        >
          <option value="">No session link</option>
          {matchingSessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.name}
            </option>
          ))}
        </select>
        <span id={sessionHelpId} className="staff-note">
          A session link is optional for every document date. Only a session in
          the same office and term on this date can be linked. The document date
          and Legislative Term are still required.
        </span>
      </label>
      {sessionNotice}
    </>
  );
  const termControl =
    collection === "committees" ? (
      <label>
        Legislative Term
        <select
          name="term_id"
          required
          value={manualTerm}
          onChange={(e) => setManualTerm(e.target.value)}
        >
          <option value="">Select a term</option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {termDisplayName(t, options.today)}
            </option>
          ))}
        </select>
      </label>
    ) : (
      <label>
        Assigned Legislative Term
        <output
          className="staff-derived-value"
          aria-label="Assigned Legislative Term"
        >
          {assignedTerm
            ? termDisplayName(assignedTerm, options.today)
            : "No matching term"}
        </output>
        <span className="staff-note">
          Determined by the record date.{" "}
          {termId
            ? ""
            : "Choose a date covered by a Legislative Term. Ask Superadmin to create missing terms."}
        </span>
      </label>
    );
  const input = (
    name: string,
    label: string,
    type = "text",
    required = true,
  ) => (
    <label key={name}>
      {label}
      {type === "date" ? (
        <DateInput
          aria-label={label}
          name={name}
          required={required}
          defaultValue={String(row[name] || "")}
          onChange={(date) => {
            const nextTermId = termForDate(terms, date)?.id;
            if (nextTermId !== termId) clearAuthors();
            if (
              !options.sessions.some(
                (session) =>
                  session.id === sessionId &&
                  session.date === date &&
                  session.termId === nextTermId,
              )
            )
              setSessionId("");
            setRecordDate(date);
            onDateChange?.(date);
          }}
        />
      ) : (
        <input
          aria-label={label}
          name={name}
          type={type}
          required={required}
          defaultValue={
            name === "number" &&
            (collection === "resolutions" || collection === "ordinances")
              ? documentNumberForEditor(row.number, row.year)
              : String(row[name] || "")
          }
          onChange={
            name === "year" ? (e) => setArchiveYear(e.target.value) : undefined
          }
        />
      )}
    </label>
  );
  const select = (
    name: string,
    label: string,
    items: RelationOption[],
    required = true,
  ) => (
    <label key={`${name}:${termId || "unassigned"}`}>
      {label}
      <select
        aria-label={label}
        name={name}
        required={required}
        defaultValue={String(row[name] || "")}
      >
        <option value="">{required ? "Select..." : "N/A"}</option>
        {items
          .filter((o) => Boolean(termId) && o.termId === termId)
          .map((o) => (
            <option value={o.id} key={o.id}>
              {o.name}
            </option>
          ))}
      </select>
    </label>
  );
  const body = (name: string) => (
    <label>
      Body
      <textarea
        aria-label="Body"
        name={name}
        rows={10}
        required
        defaultValue={String(row[name] || "")}
      />
    </label>
  );
  if (collection === "sessions")
    return (
      <>
        {input("date", "Date", "date")}
        {termControl}
        {input("name", "Name")}
        {input("number", "No. (Session Number)")}
        <label>
          Type
          <select
            aria-label="Type"
            name="type"
            required
            defaultValue={String(row.type || "")}
          >
            <option value="">Select...</option>
            <option value="Regular session">Regular</option>
            <option value="Special session">Special</option>
            {row.type === "Caucus meeting" && <option>Caucus meeting</option>}
          </select>
        </label>
      </>
    );
  if (collection === "committees")
    return (
      <>
        {termControl}
        {row.id && row.master_id ? (
          <label>
            Master Committee
            <input type="hidden" name="master_id" value={masterId} />
            <input readOnly value={masterName || String(row.name || "")} />
          </label>
        ) : (
          <label>
            Master Committee
            <select
              name="master_id"
              required
              value={masterId}
              onChange={(event) => setMasterId(event.target.value)}
            >
              <option value="">Select a master committee</option>
              {(options.masters || []).map((master) => (
                <option key={master.id} value={master.id}>
                  {master.name}
                </option>
              ))}
            </select>
            {Boolean(row.id) && (
              <span className="staff-note">
                Review this historical record before associating it. Its saved
                name and ID will be preserved.
              </span>
            )}
          </label>
        )}
        {Boolean(row.id && row.name && row.name !== masterName) && (
          <p className="staff-note">
            Saved historical name: {String(row.name)}. This name is preserved
            for this term.
          </p>
        )}
        <label>
          Committee description (optional)
          <textarea
            aria-label="Committee description"
            aria-describedby="committee-description-help"
            name="responsibility"
            rows={4}
            maxLength={COMMITTEE_DESCRIPTION_MAX_LENGTH}
            value={committeeDescription}
            onChange={(event) => setCommitteeDescription(event.target.value)}
          />
          <span id="committee-description-help" className="staff-note">
            {committeeDescription.length}/{COMMITTEE_DESCRIPTION_MAX_LENGTH}{" "}
            characters. Describe the committee’s responsibilities. Line breaks
            appear on the public page.
          </span>
        </label>
        {select("chair_id", "Chairperson", options.officials, false)}
        {select("vice_chair_id", "Vice-Chairperson", options.officials, false)}
        {[1, 2, 3, 4].map((n) =>
          select(`member_${n}_id`, `Member ${n}`, options.officials, false),
        )}
        {Boolean(row.chair && !row.chair_id) && (
          <p className="staff-note">
            Existing chair text: {String(row.chair)}. Select the matching
            official to link this committee.
          </p>
        )}
      </>
    );
  if (collection === "ordinances" || collection === "resolutions")
    return (
      <>
        {input("date_approved", "Date", "date")}
        {termControl}
        {input("title", "Title")}
        {input("number", "Document Number")}
        <p className="staff-note">
          Enter the number only; enter its year in Year.
        </p>
        <label>
          Approval method
          <select
            name="approval_mode"
            aria-label="Approval method"
            aria-describedby="approval-method-help"
            required
            value={approvalMode}
            onChange={(event) => {
              const nextMode = documentApprovalMode(event.target.value);
              if (nextMode === "mass_motion") clearAuthors();
              setApprovalMode(nextMode);
            }}
          >
            <option value="authored">Individual author</option>
            <option value="mass_motion">Mass motion</option>
          </select>
          <span id="approval-method-help" className="staff-note">
            {approvalMode === "mass_motion"
              ? "Approved collectively, without an individual author or co-author."
              : "Choose the Sangguniang Bayan author and up to two optional co-authors."}
          </span>
        </label>
        {approvalMode === "authored" && (
          <>
            {authorSelect(
              "author_id",
              "Author",
              currentAuthorId,
              setAuthorId,
              [currentCoAuthorId, currentCoAuthor2Id],
              true,
            )}
            {authorSelect(
              "co_author_id",
              "Co-author",
              currentCoAuthorId,
              (value) => {
                setCoAuthorId(value);
                if (!value) setCoAuthor2Id("");
              },
              [currentAuthorId, currentCoAuthor2Id],
            )}
            {authorSelect(
              "co_author_2_id",
              "Second co-author",
              currentCoAuthor2Id,
              setCoAuthor2Id,
              [currentAuthorId, currentCoAuthorId],
            )}
          </>
        )}
        {approvalMode === "authored" &&
          Boolean(row.author && !row.author_id) && (
            <p className="staff-note">
              Existing author: {String(row.author)}. Select the matching
              official.
            </p>
          )}
        {approvalMode === "authored" &&
          Boolean(row.co_author && !row.co_author_id) && (
            <p className="staff-note">
              Existing co-author: {String(row.co_author)}. Select the matching
              official to preserve this attribution when saving.
            </p>
          )}
        {input("year", "Year", "number")}
        {!archiveUploadsEnabled && (
          <label>
            Archive PDF filename (optional)
            <input
              aria-label="Archive PDF filename"
              aria-describedby={archiveHelpId}
              name="archive_filename"
              maxLength={180}
              value={archiveFilename}
              onChange={(event) => setArchiveFilename(event.target.value)}
              placeholder={
                collection === "resolutions" ? "RN2322026.pdf" : "ON1292026.pdf"
              }
            />
            <span id={archiveHelpId} className="staff-note">
              Enter the filename including .pdf. The document type and year set
              its folders automatically. Leave blank to use the uploaded PDF.
              {archivePath && (
                <>
                  <br />
                  Archive path: {archivePath}
                </>
              )}
              {archiveError && (
                <>
                  <br />
                  {archiveError}
                </>
              )}
            </span>
          </label>
        )}
        {select("committee_id", "Category", options.committees)}
        {body("summary")}
        {sessionControl}
      </>
    );
  return (
    <>
      {row.document_type ? (
        <input type="hidden" name="document_type" value={documentType} />
      ) : (
        <label>
          Document type
          <select
            name="document_type"
            aria-label="Document type"
            value={documentType}
            required
            onChange={(e) => {
              setDocumentType(e.target.value);
              if (e.target.value === "executive-order") setSessionId("");
            }}
          >
            <option value="">
              Select a type for this existing document...
            </option>
            <option value="agenda">Agenda</option>
            <option value="minutes">Minutes</option>
            <option value="executive-order">Executive Order (EO)</option>
          </select>
        </label>
      )}
      {input("date", "Date", "date")}
      {sessionOptional ? sessionControl : sessionNotice}
      {termControl}
      {input("title", "Title")}
      {body("description")}
    </>
  );
}

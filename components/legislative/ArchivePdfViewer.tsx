export function ArchivePdfViewer({
  url,
  title,
}: {
  url: string;
  title: string;
}) {
  return (
    <div className="record-pdf-preview">
      <a className="text-link" href={url} target="_blank" rel="noreferrer">
        Open PDF in new tab
      </a>
      <p className="meta">
        If the embedded PDF is blank on your phone, open it in a new tab.
      </p>
      <iframe src={url} title={title} referrerPolicy="no-referrer" />
    </div>
  );
}

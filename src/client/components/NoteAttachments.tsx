import { useMutation } from "@tanstack/react-query";
import { Paperclip, Trash2 } from "lucide-react";
import type { Note } from "../../shared/types";
import { api } from "../api";
import { openAttachment } from "../lib/attachmentViewer";
import { base } from "../lib/base";
import { isImageFile } from "../lib/utils";

export function NoteAttachments({
  note,
  editable = false,
}: {
  note: Note;
  editable?: boolean;
}) {
  const remove = useMutation({
    mutationFn: (attachmentId: number) =>
      api.deleteAttachment(note.id, attachmentId),
  });
  if (!note.attachments.length) return null;
  return (
    <ul className="mt-2 space-y-2">
      {note.attachments.map((file) => {
        const url = `${base}/uploads/${encodeURIComponent(file.file_path)}`;
        const open = () =>
          openAttachment({
            name: file.original_name,
            url,
            downloadUrl: `${base}/api/notes/${note.id}/attachments/${file.id}`,
          });
        return (
          <li key={file.id}>
            {isImageFile(file.file_path) ? (
              <button
                type="button"
                onClick={open}
                className="block cursor-pointer"
              >
                <img
                  loading="lazy"
                  src={url}
                  alt={file.original_name}
                  className="mb-1 max-h-48 max-w-full rounded-lg border border-line object-contain"
                />
              </button>
            ) : null}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={open}
                className="inline-flex min-w-0 cursor-pointer text-left items-center gap-1.5 text-xs font-medium text-leaf hover:underline [overflow-wrap:anywhere]"
              >
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                {file.original_name}
              </button>
              {editable ? (
                <button
                  type="button"
                  className="cursor-pointer text-ink-muted hover:text-danger"
                  disabled={remove.isPending}
                  aria-label={`Remove ${file.original_name}`}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remove ${file.original_name} from this note?`,
                      )
                    )
                      remove.mutate(file.id);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

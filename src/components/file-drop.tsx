"use client";
import { useState, type ReactNode } from "react";

// A box to tap for a file, or to drop one on: the whole box is the <label>
// of a hidden file input (see .drop in globals.css).
export function FileDrop({
  className,
  accept,
  disabled = false,
  onFile,
  children,
}: {
  className: string;
  accept: string;
  disabled?: boolean;
  onFile: (file: File | undefined) => void;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`drop ${className}${over ? " over" : ""}`}
      onDragOver={e => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault();
        setOver(false);
        if (!disabled) onFile(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={e => {
          onFile(e.target.files?.[0]);
          // so picking the same file again still counts
          e.target.value = "";
        }}
      />
      {children}
    </label>
  );
}

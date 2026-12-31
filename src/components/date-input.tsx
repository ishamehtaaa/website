"use client";
import { useState, type ComponentProps } from "react";
import { dayText } from "@/lib/dates";
import "./date-input.css";

// A browser writes a date field in its own region's order (2026-12-03 in
// Canada) and a page can't change that. So the date is written over the field
// in the site's order, and a press opens the calendar. Typing a date shows the
// browser's own version until you leave the field.
export function DateInput({ onChange, onClick, onKeyDown, onBlur, ...props }: Omit<ComponentProps<"input">, "type" | "value" | "defaultValue"> & { value?: string; defaultValue?: string }) {
  const [own, setOwn] = useState(props.defaultValue ?? "");
  const [typing, setTyping] = useState(false);
  const value = props.value ?? own;
  return (
    <span className="date-in" data-typing={typing || undefined}>
      <input
        {...props}
        type="date"
        onChange={e => {
          setOwn(e.target.value);
          onChange?.(e);
        }}
        onClick={e => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // no calendar to open here: the field still takes typing
          }
          onClick?.(e);
        }}
        onKeyDown={e => {
          if (/^(\d|Arrow.*|Backspace|Delete)$/.test(e.key)) setTyping(true);
          onKeyDown?.(e);
        }}
        onBlur={e => {
          setTyping(false);
          onBlur?.(e);
        }}
      />
      <span className={value ? "date-text" : "date-text none"} aria-hidden="true">
        {value ? dayText(value) : "pick a day"}
      </span>
    </span>
  );
}

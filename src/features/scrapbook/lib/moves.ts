"use client";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { flash } from "@/components/flash";
import { api, errorMessage } from "@/lib/api";
import type { Item } from "@/lib/types";

// Something done to one item on the board, and how to take it back.
export type Step = { id: number; undo: () => void; redo: () => void };

// Undo and redo for this visit. A step outlives the render it was made in, so
// what it runs should read refs, not state.
export function useHistory() {
  const past = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  const [can, setCan] = useState({ undo: false, redo: false });
  const changed = () => setCan({ undo: past.current.length > 0, redo: future.current.length > 0 });

  return {
    can,
    add(step: Step) {
      past.current.push(step);
      future.current = [];
      changed();
    },
    undo() {
      const step = past.current.pop();
      if (!step) return;
      future.current.push(step);
      step.undo();
      changed();
    },
    redo() {
      const step = future.current.pop();
      if (!step) return;
      past.current.push(step);
      step.redo();
      changed();
    },
    // steps that can't be taken back any more
    forget(gone: (step: Step) => boolean) {
      past.current = past.current.filter(s => !gone(s));
      future.current = future.current.filter(s => !gone(s));
      changed();
    },
  };
}

const SPOT = ["x", "y", "scale", "mx", "my", "mscale", "rotation", "z"] as const;
type Spot = Pick<Item, (typeof SPOT)[number]>;

const spotOf = (it: Item) => Object.fromEntries(SPOT.map(k => [k, it[k]])) as Spot;
const difference = (from: Spot, to: Partial<Spot>): Partial<Spot> =>
  Object.fromEntries(SPOT.filter(k => k in to && to[k] !== from[k]).map(k => [k, to[k]]));

type Move = {
  saved: Spot; // where the server has it
  wanted: Spot; // where it is on screen
  liftedFrom?: number; // its z before the drag under way brought it to the top
  saving: boolean;
};

// Where things are on the board: shown at once, saved behind. Each item saves
// one change at a time, so a slow save can't land on top of a newer one, and
// one that fails goes back to where the server has it.
export function useMoves(items: Item[], setItems: Dispatch<SetStateAction<Item[]>>, history: ReturnType<typeof useHistory>) {
  const moves = useRef(new Map<number, Move>());

  function moveOf(item: Item): Move {
    let m = moves.current.get(item.id);
    if (!m) moves.current.set(item.id, (m = { saved: spotOf(item), wanted: spotOf(item), saving: false }));
    return m;
  }

  function show(id: number, m: Move, spot: Partial<Spot>) {
    m.wanted = { ...m.wanted, ...spot };
    setItems(list => list.map(it => (it.id === id ? { ...it, ...spot } : it)));
  }

  async function save(id: number, m: Move) {
    if (m.saving) return; // the save under way picks this up when it's done
    m.saving = true;
    for (;;) {
      const to = m.wanted;
      const body = difference(m.saved, to);
      if (!Object.keys(body).length) break;
      try {
        await api(`/api/items/${id}`, { method: "PATCH", body });
        m.saved = { ...m.saved, ...body };
      } catch (err) {
        if (m.wanted !== to) continue; // moved again since, so try that instead
        show(id, m, m.saved);
        history.forget(s => s.id === id);
        flash(`${errorMessage(err, "couldn't save that move")}, so it's back where it was`);
        break;
      }
    }
    m.saving = false;
  }

  function put(id: number, spot: Partial<Spot>) {
    const m = moves.current.get(id);
    if (!m) return;
    show(id, m, spot);
    void save(id, m);
  }

  return {
    // to the top of the pile, as a drag starts. Saved with the move that ends it.
    lift(id: number) {
      const item = items.find(it => it.id === id);
      if (!item) return;
      const others = Math.max(-1, ...items.filter(it => it.id !== id).map(it => it.z));
      const m = moveOf(item);
      m.liftedFrom = item.z;
      if (item.z <= others) show(id, m, { z: others + 1 });
    },
    // `from` is where it looked to be, which on a phone may not be saved yet
    move(id: number, from: Partial<Spot>, to: Partial<Spot>) {
      const item = items.find(it => it.id === id);
      if (!item) return;
      const m = moveOf(item);
      const { z } = m.wanted;
      const before = { ...from, z: m.liftedFrom ?? z };
      const after = { ...to, z };
      m.liftedFrom = undefined;
      if (!Object.keys(difference({ ...m.wanted, ...before }, after)).length) return;
      put(id, after);
      history.add({ id, undo: () => put(id, before), redo: () => put(id, after) });
    },
    // it's back from the trash, just as the server has it
    forget: (id: number) => void moves.current.delete(id),
  };
}

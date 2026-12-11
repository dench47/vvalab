// Вертикальный сортируемый список (dnd-kit): порядок меняется перетаскиванием
// за ручку, клики по содержимому работают как обычно.
import { ReactNode } from "react";
import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export type SortableRow = { id: string; content: ReactNode };

export default function SortableList({
  rows,
  onOrder,
  sortable = true,
  listClassName = "space-y-5",
}: {
  rows: SortableRow[];
  onOrder: (ids: string[]) => void;
  sortable?: boolean;
  // отступы между строками: для уроков внутри раздела нужен плотный список
  listClassName?: string;
}) {
  if (!sortable) {
    return (
      <ul className={listClassName}>
        {rows.map((row) => (
          <li key={row.id}>{row.content}</li>
        ))}
      </ul>
    );
  }
  const ids = rows.map((r) => r.id);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function dragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onOrder(arrayMove(ids, from, to));
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className={listClassName}>
          {rows.map((row) => (
            <SortableItem key={row.id} id={row.id}>
              {row.content}
            </SortableItem>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group flex items-start gap-2 bg-transparent ${
        isDragging ? "opacity-60" : ""
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        title="перетащить"
        className="mt-0.5 cursor-grab touch-none rounded px-1 text-ink-soft/70 opacity-0 transition hover:text-ink-soft focus:opacity-100 active:cursor-grabbing group-hover:opacity-100"
      >
        ⠿
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

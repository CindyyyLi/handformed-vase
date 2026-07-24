import Link from "next/link";

interface StudioHeaderProps {
  canUndo: boolean;
  canRedo: boolean;
  saved: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onSave: () => void;
}

const steps = ["Base", "Shape", "Transform", "Surface", "Finish"];

export function StudioHeader({
  canUndo,
  canRedo,
  saved,
  onUndo,
  onRedo,
  onReset,
  onSave,
}: StudioHeaderProps) {
  return (
    <header className="flex h-[74px] shrink-0 items-center border-b border-[#dedbd2] bg-[#f8f6f0] px-5">
      <Link className="wordmark w-[250px]" href="/">
        Handformed<span className="brand-dot">.</span>
      </Link>
      <nav
        className="flex flex-1 items-center justify-center gap-1"
        aria-label="Design steps"
      >
        {steps.map((step, index) => (
          <div className="flex items-center" key={step}>
            <span
              className={`rounded-full px-3 py-2 text-[10px] font-bold uppercase tracking-[0.15em] ${
                index === 1 ? "bg-[#292b27] text-white" : "text-[#85877f]"
              }`}
            >
              {step}
            </span>
            {index < steps.length - 1 && (
              <span className="mx-1 h-px w-4 bg-[#d5d2c9]" />
            )}
          </div>
        ))}
      </nav>
      <div className="flex w-[330px] items-center justify-end gap-2">
        <button
          className="studio-icon-button"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label="Undo"
          data-testid="undo-button"
        >
          ↶
        </button>
        <button
          className="studio-icon-button"
          disabled={!canRedo}
          onClick={onRedo}
          aria-label="Redo"
          data-testid="redo-button"
        >
          ↷
        </button>
        <button className="studio-text-button" onClick={onReset}>
          Reset
        </button>
        <button className="studio-save-button" onClick={onSave}>
          {saved ? "Saved" : "Save locally"}
        </button>
      </div>
    </header>
  );
}

export function FieldHelp({ children }: { children: React.ReactNode }) {
  return (
    <span className="contextual-copilota" role="status">
      <img src="/copilota.png?v=duda-rosa-malva" width={28} height={50} alt="" />
      <span>{children}</span>
    </span>
  );
}

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full w-full overflow-hidden bg-canvas" dir="rtl">
      {/* Settings Main Content Area */}
      <div className="flex-1 overflow-y-auto bg-canvas p-6 lg:p-10">
        <div className="mx-auto w-full max-w-7xl">
          {children}
        </div>
      </div>
    </div>
  )
}

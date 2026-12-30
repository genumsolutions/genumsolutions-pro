// =====================================================================
// analyticsService - app-side page-view tracking into the shared
// `page_views` table (same table the website writes to). DISABLED to cut
// analytics reads and writes. Re-enable by restoring the insert call.
// =====================================================================

export async function recordScreenView(_path: string): Promise<void> {
  // No-op: tracking disabled.
}
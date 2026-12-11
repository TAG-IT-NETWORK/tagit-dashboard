import { redirect } from "next/navigation";

/** The console opens on the dashboard (ADMIN-UX-1), the same page the logo links to. */
export default function AdminPage() {
  redirect("/dashboard");
}

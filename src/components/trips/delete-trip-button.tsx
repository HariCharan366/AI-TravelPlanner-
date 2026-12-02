"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { removeDraftPrefix } from "@/lib/draft-storage";

interface DeleteTripButtonProps {
  tripId: string;
  tripTitle: string;
  onDeleted?: (tripId: string) => void;
}

/**
 * Reusable confirmation-guarded delete button for trip cards on both /dashboard and /trips.
 */
export function DeleteTripButton({ tripId, tripTitle, onDeleted }: DeleteTripButtonProps) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);

  async function handleConfirmDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/trips/${tripId}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Unable to delete trip.");
        return;
      }
      removeDraftPrefix(`trip:${tripId}:`);
      onDeleted?.(tripId);
      toast.success("Trip deleted from your account.");
      router.refresh();
    } catch {
      toast.error("Network error while deleting trip.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Delete ${tripTitle}`}
          disabled={deleting}
          className="shrink-0 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete saved trip?</AlertDialogTitle>
          <AlertDialogDescription>
            This will permanently delete <strong>{tripTitle}</strong>, its day-by-day itinerary,
            notes, and budget overrides from your account.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void handleConfirmDelete()}>
            Delete Trip
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

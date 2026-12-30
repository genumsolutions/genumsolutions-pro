import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { supabase } from "../../config/supabase";

type Subscriber = {
  id: string;
  email: string;
  status: string | null;
  source: string | null;
  created_at: string;
};

export default function AdminNewsletterList() {
  const [rows, setRows] = useState<Subscriber[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data, error: err } = await supabase
          .from("newsletter_subscribers")
          .select("id,email,status,source,created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        if (err) throw err;
        if (alive) setRows((data ?? []) as Subscriber[]);
      } catch (e) {
        if (alive) setError("Could not load newsletter subscribers.");
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <ActivityIndicator />
      </View>
    );
  }
  if (error) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <Text className="text-sm text-muted">{error}</Text>
      </View>
    );
  }
  return (
    <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Text className="mb-3 font-display text-2xl font-bold tracking-tight text-ink">
        Newsletter subscribers ({rows.length})
      </Text>
      <Text className="mb-4 text-xs text-muted">
        Read-only mirror. Manage on the website admin.
      </Text>
      {rows.length === 0 ? (
        <Text className="py-8 text-center text-sm text-muted">No subscribers.</Text>
      ) : (
        rows.map((r) => (
          <View key={r.id} className="mb-3 rounded-xl border border-line bg-card p-4">
            <Text className="text-sm font-bold text-ink">{r.email}</Text>
            <Text className="mt-1 text-xs text-muted">
              {r.status ?? "active"}
              {r.source ? ` · ${r.source}` : ""}
              {" · "}
              {new Date(r.created_at).toLocaleDateString()}
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}

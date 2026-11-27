// Command reference shared by `help`, `man` and the Field Guide. The text is
// exported from the web game's src/terminal/docs.js into assets/docs.json.
import 'dart:convert';

class Doc {
  Doc(Map<String, dynamic> m)
      : mission = (m['mission'] as num?)?.toInt() ?? 0,
        usage = (m['usage'] as String?) ?? '',
        summary = (m['summary'] as String?) ?? '',
        notes = m['notes'] as String?,
        examples = [
          for (final e in (m['examples'] as List?) ?? const [])
            ((e as List)[0] as String, e.length > 1 ? (e[1] as String? ?? '') : ''),
        ];
  final int mission;
  final String usage;
  final String summary;
  final String? notes;
  final List<(String, String)> examples;
}

class GuideSection {
  GuideSection(Map<String, dynamic> m)
      : mission = (m['mission'] as num).toInt(),
        title = m['title'] as String,
        names = (m['names'] as List).cast<String>();
  final int mission;
  final String title;
  final List<String> names;
}

Map<String, Doc> docs = {};
List<GuideSection> guideSections = [];

void loadDocs(String jsonText) {
  final data = jsonDecode(jsonText) as Map<String, dynamic>;
  docs = {
    for (final e in (data['docs'] as Map).entries) e.key as String: Doc(Map<String, dynamic>.from(e.value as Map)),
  };
  guideSections = [for (final s in data['sections'] as List) GuideSection(Map<String, dynamic>.from(s as Map))];
}

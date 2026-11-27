import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'src/game/game.dart';
import 'src/game/missions.dart';
import 'src/terminal/docs.dart';
import 'src/ui/home.dart';
import 'src/ui/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: K.bg2,
    systemNavigationBarColor: K.bg2,
  ));
  runApp(const CyberDetectiveApp());
}

Future<Game> loadGame() async {
  final missions = await rootBundle.loadString('assets/data/missions.json');
  final world = await rootBundle.loadString('assets/data/world.json');
  loadDocs(await rootBundle.loadString('assets/data/docs.json'));
  final dir = await getApplicationSupportDirectory();
  final file = File(p.join(dir.path, 'cyber-detective-save.json'));
  Map<String, dynamic>? saved;
  if (file.existsSync()) saved = decodeSave(await file.readAsString());
  return Game(data: CaseData.fromJson(missions), worldJson: world, saveFile: file)..boot(saved: saved);
}

class CyberDetectiveApp extends StatefulWidget {
  const CyberDetectiveApp({super.key});

  @override
  State<CyberDetectiveApp> createState() => _CyberDetectiveAppState();
}

class _CyberDetectiveAppState extends State<CyberDetectiveApp> {
  late Future<Game> _game = loadGame();

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Cyber Detective',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: FutureBuilder<Game>(
        future: _game,
        builder: (context, snap) {
          if (snap.hasData) return HomeScreen(game: snap.data!);
          if (snap.hasError) {
            return Scaffold(
              body: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    const Icon(Icons.error_outline, color: K.red, size: 40),
                    const SizedBox(height: 12),
                    Text('${snap.error}', textAlign: TextAlign.center),
                    const SizedBox(height: 12),
                    FilledButton(onPressed: () => setState(() => _game = loadGame()), child: const Text('Try again')),
                  ]),
                ),
              ),
            );
          }
          return const Scaffold(body: Center(child: CircularProgressIndicator()));
        },
      ),
    );
  }
}

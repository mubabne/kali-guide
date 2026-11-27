import 'package:flutter/material.dart';

import '../game/game.dart';
import 'case_tab.dart';
import 'dialogs.dart';
import 'guide_tab.dart';
import 'terminal_tab.dart';
import 'theme.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.game});
  final Game game;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  final _input = TermInput();
  final _guideFocus = ValueNotifier<String?>(null);
  int _tab = 0;

  Game get game => widget.game;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    game.addListener(_onGame);
    if (!game.state.onboarded) {
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        await showOnboarding(context);
        game.finishOnboarding();
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive) game.saveNow();
  }

  void _onGame() {
    if (game.caseClosedPending) {
      game.caseClosedPending = false;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        Navigator.of(context).push(MaterialPageRoute(
          fullscreenDialog: true,
          builder: (_) => CaseClosedScreen(game: game, onReplay: _reset),
        ));
      });
    }
    if (game.storageFailed) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _note('Progress could not be saved on this device.');
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    game.removeListener(_onGame);
    _input.dispose();
    _guideFocus.dispose();
    super.dispose();
  }

  void _note(String text) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }

  void _paste(String command) {
    _input.set(command);
    setState(() => _tab = 0);
    WidgetsBinding.instance.addPostFrameCallback((_) => _input.focus.requestFocus());
  }

  void _openGuide(String name) {
    setState(() => _tab = 2);
    _guideFocus.value = name;
  }

  Future<void> _reset() async {
    await game.reset();
    _input.controller.clear();
    if (!mounted) return;
    setState(() => _tab = 1);
    _note('The case has been reset.');
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: game,
      builder: (context, _) {
        final tabs = [
          TerminalTab(game: game, input: _input),
          CaseTab(game: game, onPaste: _paste, onGuide: _openGuide),
          GuideTab(game: game, onPaste: _paste, focus: _guideFocus),
          NotesTab(game: game),
        ];
        return Scaffold(
          appBar: AppBar(
            titleSpacing: 12,
            title: Row(children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.asset('assets/icons/app-icon-512.png', width: 30, height: 30),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Text('Cyber Detective', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 18)),
              ),
              _Pips(game: game),
            ]),
            actions: [
              PopupMenuButton<String>(
                onSelected: (v) async {
                  if (v == 'help') showHelp(context);
                  if (v == 'reset' && await confirmReset(context)) await _reset();
                  if (v == 'clear') game.clearScreen();
                  if (v == 'smaller') termFont.value = (termFont.value - 1).clamp(9, 20);
                  if (v == 'larger') termFont.value = (termFont.value + 1).clamp(9, 20);
                },
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'help', child: Text('Help')),
                  PopupMenuItem(value: 'smaller', child: Text('Smaller terminal text')),
                  PopupMenuItem(value: 'larger', child: Text('Larger terminal text')),
                  PopupMenuItem(value: 'clear', child: Text('Clear terminal')),
                  PopupMenuItem(value: 'reset', child: Text('Reset case')),
                ],
              ),
            ],
          ),
          body: IndexedStack(index: _tab, children: tabs),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _tab,
            height: 64,
            onDestinationSelected: (i) {
              if (i != 0) FocusScope.of(context).unfocus();
              setState(() => _tab = i);
            },
            destinations: [
              const NavigationDestination(icon: Icon(Icons.terminal_outlined), selectedIcon: Icon(Icons.terminal), label: 'Terminal'),
              NavigationDestination(
                icon: Badge(
                  isLabelVisible: game.missionComplete(),
                  backgroundColor: K.accent,
                  smallSize: 8,
                  child: const Icon(Icons.assignment_outlined),
                ),
                selectedIcon: const Icon(Icons.assignment),
                label: 'Case',
              ),
              const NavigationDestination(icon: Icon(Icons.menu_book_outlined), selectedIcon: Icon(Icons.menu_book), label: 'Guide'),
              const NavigationDestination(icon: Icon(Icons.edit_note_outlined), selectedIcon: Icon(Icons.edit_note), label: 'Notes'),
            ],
          ),
        );
      },
    );
  }
}

/// Mission progress: one dot per mission.
class _Pips extends StatelessWidget {
  const _Pips({required this.game});
  final Game game;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final (i, m) in game.missions.indexed)
          Builder(builder: (context) {
            final complete = i < game.state.mission || (i == game.state.mission && game.missionComplete(m));
            final current = i == game.state.mission;
            return Tooltip(
              message: 'Mission ${m.number}: ${m.title}',
              child: Container(
                width: 20,
                height: 20,
                margin: const EdgeInsets.only(left: 4),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: complete ? K.accent : (current ? K.okBg : K.panel2),
                  border: Border.all(color: complete || current ? K.accent : K.line2),
                ),
                child: complete
                    ? const Icon(Icons.check, size: 13, color: K.accentInk)
                    : Text('${m.number}', style: TextStyle(fontSize: 11, color: current ? K.accent : K.muted)),
              ),
            );
          }),
      ],
    );
  }
}

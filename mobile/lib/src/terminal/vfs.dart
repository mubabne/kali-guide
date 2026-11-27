// Virtual filesystem with Unix-style ownership and permission checks.
// Ported from the web game's src/terminal/vfs.js. Nodes serialise to the
// same JSON shape, so the starting world is exported straight from the web.
import 'dart:convert';

const errText = {
  'ENOENT': 'No such file or directory',
  'ENOTDIR': 'Not a directory',
  'EACCES': 'Permission denied',
  'EISDIR': 'Is a directory',
  'EEXIST': 'File exists',
  'EPERM': 'Operation not permitted',
  'ENOTEMPTY': 'Directory not empty',
  'EINVAL_MOVE': 'Invalid argument: cannot move a directory into itself',
};

class FsError implements Exception {
  FsError(this.code) : message = errText[code] ?? code;
  final String code;
  final String message;
  @override
  String toString() => message;
}

/// Any other command failure with a message (like JS `throw new Error(...)`).
class CommandError implements Exception {
  CommandError(this.message);
  final String message;
  @override
  String toString() => message;
}

class Node {
  Node({
    required this.type,
    required this.mode,
    required this.owner,
    required this.group,
    required this.mtime,
    required this.atime,
    required this.ctime,
    this.content,
    this.size,
    Map<String, Node>? children,
    Map<String, Object?>? extra,
  })  : children = children ?? (type == 'dir' ? <String, Node>{} : null),
        extra = extra ?? {};

  String type;
  int mode;
  String owner;
  String group;
  String mtime;
  String atime;
  String ctime;
  String? content;
  int? size;
  Map<String, Node>? children;

  /// Fields this port doesn't use, kept so saves round-trip.
  final Map<String, Object?> extra;

  bool get isDir => type == 'dir';
  bool get isFile => type == 'file';

  static const _known = {'type', 'mode', 'owner', 'group', 'mtime', 'atime', 'ctime', 'content', 'size', 'children'};

  factory Node.fromJson(Map<String, dynamic> j) => Node(
        type: j['type'] as String,
        mode: (j['mode'] as num).toInt(),
        owner: j['owner'] as String,
        group: j['group'] as String,
        mtime: j['mtime'] as String,
        atime: (j['atime'] ?? j['mtime']) as String,
        ctime: (j['ctime'] ?? j['mtime']) as String,
        content: j['content'] as String?,
        size: (j['size'] as num?)?.toInt(),
        children: j['children'] == null
            ? null
            : {
                for (final e in (j['children'] as Map).entries)
                  e.key as String: Node.fromJson(Map<String, dynamic>.from(e.value as Map)),
              },
        extra: {
          for (final e in j.entries)
            if (!_known.contains(e.key)) e.key: e.value,
        },
      );

  Map<String, Object?> toJson() => {
        'type': type,
        'mode': mode,
        'owner': owner,
        'group': group,
        'mtime': mtime,
        'atime': atime,
        'ctime': ctime,
        ...extra,
        if (content != null) 'content': content,
        if (size != null) 'size': size,
        if (children != null) 'children': {for (final e in children!.entries) e.key: e.value.toJson()},
      };
}

class User {
  User({
    required this.name,
    required this.uid,
    required this.gid,
    required this.gecos,
    required this.home,
    required this.shell,
    required this.primaryGroup,
    required this.groups,
  });
  final String name;
  final int uid;
  final int gid;
  final String gecos;
  final String home;
  final String shell;
  final String primaryGroup;
  final List<String> groups;
}

class Group {
  Group(this.name, this.gid, this.members);
  final String name;
  final int gid;
  final List<String> members;
}

class Resolved {
  Resolved(this.abs, this.node, this.parent, this.name);
  final String abs;
  final Node? node;
  final Node? parent;
  final String name;
}

List<String> splitPath(String path) => path.split('/').where((p) => p.isNotEmpty && p != '.').toList();

/// Lexically resolves [path] against [cwd] into an absolute, normalised path.
String absolutePath(String path, [String cwd = '/']) {
  final parts = path.startsWith('/') ? <String>[] : splitPath(cwd);
  for (final part in splitPath(path)) {
    if (part == '..') {
      if (parts.isNotEmpty) parts.removeLast();
    } else {
      parts.add(part);
    }
  }
  return '/${parts.join('/')}';
}

String basename(String path) {
  final parts = splitPath(path);
  return parts.isEmpty ? '/' : parts.last;
}

String dirname(String abs) {
  final parts = splitPath(abs);
  if (parts.isNotEmpty) parts.removeLast();
  return '/${parts.join('/')}';
}

class VFS {
  VFS(this.root, {String Function()? clock}) : clock = clock ?? (() => '2026-03-15 09:30:00');

  Node root;
  String Function() clock;
  bool dirty = false;
  final List<void Function()> _listeners = [];

  void onChange(void Function() fn) => _listeners.add(fn);

  void touched() {
    dirty = true;
    for (final fn in _listeners) {
      fn();
    }
  }

  String toJsonString() => jsonEncode(root.toJson());

  // ---------- accounts (read from /etc/passwd and /etc/group on the virtual disk) ----------

  String readSystemFile(String path) {
    final node = getNode(path);
    return node != null && node.isFile ? (node.content ?? '') : '';
  }

  Map<String, User> users() {
    final groups = this.groups();
    final out = <String, User>{};
    for (final line in readSystemFile('/etc/passwd').split('\n')) {
      final f = line.split(':');
      if (f.length < 7) continue;
      final name = f[0];
      final uid = int.tryParse(f[2]) ?? -1;
      final gid = int.tryParse(f[3]) ?? -1;
      Group? primary;
      for (final g in groups.values) {
        if (g.gid == gid) {
          primary = g;
          break;
        }
      }
      final member = groups.values.where((g) => g.members.contains(name) && g != primary);
      final primaryName = primary?.name ?? '$gid';
      out[name] = User(
        name: name,
        uid: uid,
        gid: gid,
        gecos: f[4],
        home: f[5],
        shell: f[6],
        primaryGroup: primaryName,
        groups: [primaryName, ...member.map((g) => g.name)],
      );
    }
    return out;
  }

  Map<String, Group> groups() {
    final out = <String, Group>{};
    for (final line in readSystemFile('/etc/group').split('\n')) {
      final f = line.split(':');
      if (f.length < 4) continue;
      out[f[0]] = Group(f[0], int.tryParse(f[2]) ?? -1, f[3].isEmpty ? [] : f[3].split(','));
    }
    return out;
  }

  User? user(String name) => users()[name];

  // ---------- permissions ----------

  /// want: 4 = read, 2 = write, 1 = execute/search
  bool can(User user, Node node, int want) {
    if (user.uid == 0) {
      if (want == 1 && node.isFile) return (node.mode & 0x49) != 0; // 0o111
      return true;
    }
    var shift = 0;
    if (node.owner == user.name) {
      shift = 6;
    } else if (user.groups.contains(node.group)) {
      shift = 3;
    }
    return ((node.mode >> shift) & want) == want;
  }

  // ---------- lookup ----------

  /// Raw lookup by absolute path, no permission checks (used by game logic).
  Node? getNode(String abs) {
    Node? node = root;
    for (final part in splitPath(abs)) {
      if (part == '..') continue;
      if (node == null || !node.isDir) return null;
      node = node.children![part];
    }
    return node;
  }

  /// Resolves a path as [user] would, enforcing search (x) permission on
  /// every directory walked through. With [allowMissing], a missing final
  /// component returns node = null.
  Resolved resolve(String path, String cwd, User user, {bool allowMissing = false}) {
    final abs = absolutePath(path, cwd);
    final parts = splitPath(abs);
    Node node = root;
    Node? parent;
    for (var i = 0; i < parts.length; i++) {
      if (!node.isDir) throw FsError('ENOTDIR');
      if (!can(user, node, 1)) throw FsError('EACCES');
      parent = node;
      final next = node.children![parts[i]];
      if (next == null) {
        if (allowMissing && i == parts.length - 1) return Resolved(abs, null, parent, parts[i]);
        throw FsError('ENOENT');
      }
      node = next;
    }
    // a trailing slash on a file ("notes.txt/") is an error in Linux
    if (path.endsWith('/') && !node.isDir && path != '/') throw FsError('ENOTDIR');
    return Resolved(abs, node, parent, parts.isEmpty ? '/' : parts.last);
  }

  String readFile(String path, String cwd, User user) {
    final node = resolve(path, cwd, user).node!;
    if (node.isDir) throw FsError('EISDIR');
    if (!can(user, node, 4)) throw FsError('EACCES');
    return node.content ?? '';
  }

  Resolved listDir(String path, String cwd, User user) {
    final r = resolve(path, cwd, user);
    if (!r.node!.isDir) throw FsError('ENOTDIR');
    if (!can(user, r.node!, 4)) throw FsError('EACCES');
    return r;
  }

  // ---------- mutation ----------

  Node newNode(String type, User user, {String? content, int? mode, int? size}) {
    final now = clock();
    return Node(
      type: type,
      mode: mode ?? (type == 'dir' ? 0x1ED : 0x1A4), // 0o755 : 0o644
      owner: user.name,
      group: user.primaryGroup,
      mtime: now,
      atime: now,
      ctime: now,
      content: type == 'dir' ? null : (content ?? ''),
      size: size,
    );
  }

  void writeFile(String path, String content, String cwd, User user, {bool append = false}) {
    final r = resolve(path, cwd, user, allowMissing: true);
    if (r.abs == '/dev/null') return;
    final now = clock();
    final node = r.node;
    if (node != null) {
      if (node.isDir) throw FsError('EISDIR');
      if (!can(user, node, 2)) throw FsError('EACCES');
      node.content = append ? (node.content ?? '') + content : content;
      node.size = null;
      node.mtime = node.ctime = now;
    } else {
      final parent = r.parent!;
      if (!can(user, parent, 2) || !can(user, parent, 1)) throw FsError('EACCES');
      parent.children![r.name] = newNode('file', user, content: content);
      parent.mtime = parent.ctime = now;
    }
    touched();
  }

  void touch(String path, String cwd, User user) {
    final r = resolve(path, cwd, user, allowMissing: true);
    final node = r.node;
    if (node != null) {
      if (!can(user, node, 2) && node.owner != user.name && user.uid != 0) throw FsError('EACCES');
      node.mtime = node.atime = node.ctime = clock();
      touched();
      return;
    }
    writeFile(path, '', cwd, user);
  }

  void mkdir(String path, String cwd, User user, {bool parents = false}) {
    if (parents) {
      final abs = absolutePath(path, cwd);
      var sofar = '';
      for (final part in splitPath(abs)) {
        sofar += '/$part';
        final existing = getNode(sofar);
        if (existing != null && existing.isDir) continue;
        if (existing != null) throw FsError('EEXIST');
        mkdir(sofar, '/', user);
      }
      return;
    }
    final r = resolve(path, cwd, user, allowMissing: true);
    if (r.node != null) throw FsError('EEXIST');
    final parent = r.parent!;
    if (!can(user, parent, 2) || !can(user, parent, 1)) throw FsError('EACCES');
    parent.children![r.name] = newNode('dir', user);
    parent.mtime = parent.ctime = clock();
    touched();
  }

  /// May [user] unlink [node] from directory [parent]? (honours the sticky bit)
  bool canUnlink(User user, Node parent, Node node) {
    if (!can(user, parent, 2) || !can(user, parent, 1)) return false;
    if (parent.mode & 0x200 != 0) {
      // 0o1000
      return user.uid == 0 || node.owner == user.name || parent.owner == user.name;
    }
    return true;
  }

  void remove(String path, String cwd, User user, {bool recursive = false}) {
    final r = resolve(path, cwd, user);
    if (r.abs == '/') throw FsError('EPERM');
    final node = r.node!;
    if (node.isDir && !recursive) throw FsError('EISDIR');
    if (!canUnlink(user, r.parent!, node)) throw FsError('EACCES');
    if (node.isDir) assertRemovableTree(node, user);
    r.parent!.children!.remove(r.name);
    r.parent!.mtime = r.parent!.ctime = clock();
    touched();
  }

  void assertRemovableTree(Node dir, User user) {
    final names = dir.children!.keys.toList();
    if (names.isEmpty) return;
    if (!can(user, dir, 4) || !can(user, dir, 2) || !can(user, dir, 1)) throw FsError('EACCES');
    for (final name in names) {
      final child = dir.children![name]!;
      if (child.isDir) assertRemovableTree(child, user);
    }
  }

  Node chmod(String path, int mode, String cwd, User user) {
    final node = resolve(path, cwd, user).node!;
    if (user.uid != 0 && node.owner != user.name) throw FsError('EPERM');
    node.mode = mode & 0xFFF; // 0o7777
    node.ctime = clock();
    touched();
    return node;
  }

  void copy(String src, String dest, String cwd, User user) {
    final s = resolve(src, cwd, user);
    final sn = s.node!;
    if (sn.isDir) throw FsError('EISDIR');
    if (!can(user, sn, 4)) throw FsError('EACCES');
    var d = resolve(dest, cwd, user, allowMissing: true);
    if (d.node != null && d.node!.isDir) {
      d = resolve(absolutePath(s.name, d.abs), '/', user, allowMissing: true);
    }
    if (identical(d.node, sn)) throw CommandError("'$src' and '$dest' are the same file");
    final content = sn.content ?? '';
    if (d.node != null) {
      writeFile(d.abs, content, '/', user);
      if (sn.size != null && sn.size != 0) d.node!.size = sn.size;
    } else {
      final parent = d.parent!;
      if (!can(user, parent, 2) || !can(user, parent, 1)) throw FsError('EACCES');
      parent.children![d.name] = newNode(
        'file',
        user,
        content: content,
        mode: sn.mode & 0x1FF & ~0x12, // & 0o777 & ~0o022
        size: (sn.size != null && sn.size != 0) ? sn.size : null,
      );
      parent.mtime = parent.ctime = clock();
      touched();
    }
  }

  void move(String src, String dest, String cwd, User user) {
    final s = resolve(src, cwd, user);
    if (s.abs == '/') throw FsError('EPERM');
    var d = resolve(dest, cwd, user, allowMissing: true);
    if (d.node != null && d.node!.isDir) {
      d = resolve(absolutePath(s.name, d.abs), '/', user, allowMissing: true);
    }
    if (d.abs == s.abs) return;
    final sn = s.node!;
    if (sn.isDir && '${d.abs}/'.startsWith('${s.abs}/')) throw FsError('EINVAL_MOVE');
    if (!canUnlink(user, s.parent!, sn)) throw FsError('EACCES');
    if (!can(user, d.parent!, 2) || !can(user, d.parent!, 1)) throw FsError('EACCES');
    if (d.node != null && d.node!.isDir) throw FsError('EISDIR');
    s.parent!.children!.remove(s.name);
    d.parent!.children![d.name] = sn;
    final now = clock();
    s.parent!.mtime = d.parent!.mtime = now;
    sn.ctime = now;
    touched();
  }
}

int fileSize(Node node) {
  if (node.isDir) return 4096;
  return node.size ?? utf8.encode(node.content ?? '').length;
}

String modeString(Node node) {
  final m = node.mode;
  final t = node.isDir ? 'd' : '-';
  String rwx(int bits, bool special, String specialChar) {
    final r = bits & 4 != 0 ? 'r' : '-';
    final w = bits & 2 != 0 ? 'w' : '-';
    var x = bits & 1 != 0 ? 'x' : '-';
    if (special) x = bits & 1 != 0 ? specialChar : specialChar.toUpperCase();
    return r + w + x;
  }

  return t +
      rwx((m >> 6) & 7, m & 0x800 != 0, 's') + // 0o4000
      rwx((m >> 3) & 7, m & 0x400 != 0, 's') + // 0o2000
      rwx(m & 7, m & 0x200 != 0, 't'); // 0o1000
}

String octal(int mode, [int width = 3]) => (mode & 0xFFF).toRadixString(8).padLeft(width, '0');

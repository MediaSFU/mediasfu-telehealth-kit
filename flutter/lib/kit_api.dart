import 'dart:convert';

import 'package:http/http.dart' as http;

/// A visit link: `https://clinic.example/visit/<id>#t=<token>`.
/// The API is assumed to live on the same origin as the link unless KIT_SERVER_URL is set at build time
/// (flutter run --dart-define=KIT_SERVER_URL=https://api.clinic.example).
class VisitLink {
  final Uri apiBase;
  final String visitId;
  final String token;

  VisitLink(this.apiBase, this.visitId, this.token);

  static VisitLink? parse(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null) return null;
    final match = RegExp(r'^/visit/([\w-]+)/?$').firstMatch(uri.path);
    final token = Uri.splitQueryString(uri.fragment)['t'];
    if (match == null || token == null || token.isEmpty) return null;
    const override = String.fromEnvironment('KIT_SERVER_URL');
    final base = override.isNotEmpty ? Uri.parse(override) : Uri.parse(uri.origin);
    return VisitLink(base, match.group(1)!, token);
  }
}

class KitApiException implements Exception {
  final int status;
  final String message;
  KitApiException(this.status, this.message);
  @override
  String toString() => message;
}

/// Thin client for the kit server. It carries the patient token only; MediaSFU keys never reach the phone.
class KitApi {
  final VisitLink link;
  KitApi(this.link);

  Uri _u(String path) => link.apiBase.replace(path: path);

  Future<Map<String, dynamic>> _send(String method, String path, [Map<String, dynamic>? body]) async {
    final headers = {'Content-Type': 'application/json', 'Authorization': 'Bearer ${link.token}'};
    final res = method == 'GET'
        ? await http.get(_u(path), headers: headers)
        : await http.post(_u(path), headers: headers, body: jsonEncode(body ?? {}));
    Map<String, dynamic> data = {};
    try {
      data = jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {}
    if (res.statusCode >= 400) {
      throw KitApiException(res.statusCode, (data['error'] as String?) ?? 'Request failed (${res.statusCode})');
    }
    return data;
  }

  Future<Map<String, dynamic>> visit() => _send('GET', '/api/visits/${link.visitId}');
  Future<Map<String, dynamic>> consentTemplate() => _send('GET', '/api/consent-template');
  Future<Map<String, dynamic>> consent(Map<String, dynamic> body) => _send('POST', '/api/visits/${link.visitId}/consent', body);
  Future<Map<String, dynamic>> join() => _send('POST', '/api/visits/${link.visitId}/join');
}

String fill(String text, Map<String, String> values) =>
    text.replaceAllMapped(RegExp(r'\{(\w+)\}'), (m) => values[m.group(1)] ?? '');

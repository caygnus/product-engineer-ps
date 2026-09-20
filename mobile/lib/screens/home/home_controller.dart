// ignore_for_file: avoid_print

import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:get/get.dart' hide Response;

class HomeController extends GetxController {
  late final Dio dio;

  final RxBool isLoading = false.obs;
  final RxString apiMessage = 'Ready for Trustworthy Memory demo'.obs;
  final RxString result = ''.obs;

  final String demoUserId = 'demo-user-problem-4';

  final TextEditingController subjectController = TextEditingController();
  final TextEditingController predicateController = TextEditingController();
  final TextEditingController valueController = TextEditingController();
  final TextEditingController queryController = TextEditingController();

  String? currentMemoryId;

  @override
  void onInit() {
    super.onInit();

    final String baseUrl = dotenv.env['API_BASE_URL'] ?? '';

    dio = Dio(
      BaseOptions(
        baseUrl: baseUrl,
        connectTimeout: const Duration(seconds: 10),
        receiveTimeout: const Duration(seconds: 10),
        headers: {'Content-Type': 'application/json'},
      ),
    );
  }

  String prettyJson(dynamic data) {
    try {
      const encoder = JsonEncoder.withIndent('  ');
      return encoder.convert(data);
    } catch (_) {
      return data.toString();
    }
  }

  Future<void> runRequest(
    String loadingMessage,
    Future<Response<dynamic>> Function() request,
  ) async {
    try {
      isLoading.value = true;
      apiMessage.value = loadingMessage;
      result.value = '';

      final response = await request();

      apiMessage.value = 'Success';
      result.value = prettyJson(response.data);
    } on DioException catch (error) {
      apiMessage.value = 'Request failed';

      result.value = prettyJson(
        error.response?.data ?? {'error': error.message},
      );

      print('Dio error: ${error.message}');
      print('Dio response: ${error.response?.data}');
    } catch (error) {
      apiMessage.value = 'Something went wrong';
      result.value = error.toString();

      print('Error: $error');
    } finally {
      isLoading.value = false;
    }
  }

  Future<void> testBackendConnection() async {
    await runRequest('Testing backend connection...', () => dio.get('/users'));
  }

  Future<void> storeManualMemory() async {
    final String subject = subjectController.text.trim();
    final String predicate = predicateController.text.trim();
    final String value = valueController.text.trim();

    if (subject.isEmpty || predicate.isEmpty || value.isEmpty) {
      apiMessage.value = 'Please fill all memory fields';
      result.value = 'Subject, predicate and value are required.';
      return;
    }

    await runRequest('Storing manual memory...', () async {
      final response = await dio.post(
        '/memories',
        data: {
          'userId': demoUserId,
          'subject': subject,
          'predicate': predicate,
          'value': value,
          'source': {
            'type': 'manual-demo',
            'messageId': 'manual-${DateTime.now().millisecondsSinceEpoch}',
            'conversationId': 'demo-conversation',
            'text': '$subject $predicate $value',
          },
          'category': 'manual',
          'importance': 'normal',
        },
      );

      currentMemoryId =
          response.data?['data']?['memoryId']?.toString() ??
          response.data?['data']?['id']?.toString();

      return response;
    });
  }

  Future<void> retrieveManualMemory() async {
    final String query = queryController.text.trim();

    if (query.isEmpty) {
      apiMessage.value = 'Enter a retrieval query';
      result.value = 'A query is required to retrieve memories.';
      return;
    }

    await runRequest(
      'Retrieving relevant memories...',
      () => dio.get(
        '/memories/retrieve',
        queryParameters: {'userId': demoUserId, 'query': query, 'limit': 5},
      ),
    );
  }

  Future<void> storePuneMemory() async {
    await runRequest('Storing Pune memory...', () async {
      final response = await dio.post(
        '/memories',
        data: {
          'userId': demoUserId,
          'subject': 'user',
          'predicate': 'lives_in',
          'value': 'Pune',
          'source': {
            'type': 'message',
            'messageId': 'demo-pune-${DateTime.now().millisecondsSinceEpoch}',
            'conversationId': 'demo-conversation',
            'text': 'I live in Pune',
          },
          'category': 'location',
          'importance': 'normal',
        },
      );

      currentMemoryId =
          response.data?['data']?['memoryId']?.toString() ??
          response.data?['data']?['id']?.toString();

      return response;
    });
  }

  Future<void> retrieveLocation() async {
    await runRequest(
      'Retrieving current location memory...',
      () => dio.get(
        '/memories/retrieve',
        queryParameters: {
          'userId': demoUserId,
          'query': 'where do I live',
          'limit': 5,
        },
      ),
    );
  }

  Future<void> correctToMumbai() async {
    if (currentMemoryId == null) {
      apiMessage.value = 'Store Pune memory first';
      result.value = 'A memory ID is required before running the correction.';
      return;
    }

    await runRequest('Correcting Pune to Mumbai...', () async {
      final response = await dio.post(
        '/memories/$currentMemoryId/correct',
        data: {
          'value': 'Mumbai',
          'source': {
            'type': 'message',
            'messageId': 'demo-mumbai-${DateTime.now().millisecondsSinceEpoch}',
            'conversationId': 'demo-conversation',
            'text': 'I moved to Mumbai',
          },
        },
      );

      currentMemoryId =
          response.data?['data']?['currentMemory']?['memoryId']?.toString() ??
          response.data?['data']?['currentMemory']?['id']?.toString();

      return response;
    });
  }

  Future<void> inspectCurrentMemory() async {
    if (currentMemoryId == null) {
      apiMessage.value = 'No current memory';
      result.value = 'Store or correct a memory first.';
      return;
    }

    await runRequest(
      'Inspecting source and lifecycle...',
      () => dio.get('/memories/$currentMemoryId'),
    );
  }

  Future<void> showMemoryHistory() async {
    await runRequest(
      'Loading memory lifecycle history...',
      () => dio.get(
        '/memories',
        queryParameters: {'userId': demoUserId, 'includeInactive': 'true'},
      ),
    );
  }

  Future<void> deleteCurrentMemory() async {
    if (currentMemoryId == null) {
      apiMessage.value = 'No memory available to delete';
      result.value = 'Store a memory first.';
      return;
    }

    await runRequest(
      'Deleting current memory...',
      () => dio.delete('/memories/$currentMemoryId'),
    );
  }

  void clearManualForm() {
    subjectController.clear();
    predicateController.clear();
    valueController.clear();
    queryController.clear();
  }

  void clearResult() {
    apiMessage.value = 'Ready for Trustworthy Memory demo';
    result.value = '';
  }

  @override
  void onClose() {
    subjectController.dispose();
    predicateController.dispose();
    valueController.dispose();
    queryController.dispose();

    super.onClose();
  }
}

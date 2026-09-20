import 'package:get/get.dart';

import 'package:mobile/screens/home/home_view.dart';

class SplashController extends GetxController {
  final RxBool isLogoVisible = false.obs;
  final RxBool isTextVisible = false.obs;
  final RxBool isCompleted = false.obs;

  @override
  void onInit() {
    super.onInit();
    startSplash();
  }

  Future<void> startSplash() async {
    await Future.delayed(const Duration(milliseconds: 300));
    isLogoVisible.value = true;
    await Future.delayed(const Duration(milliseconds: 700));
    isTextVisible.value = true;
    await Future.delayed(const Duration(milliseconds: 1800));
    isCompleted.value = true;
    if (!isClosed) {
      Get.offAll(() => HomeView());
    }
  }
}

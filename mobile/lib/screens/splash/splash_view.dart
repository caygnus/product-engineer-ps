import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:mobile/component/colors.dart';
import 'package:mobile/component/texts.dart';
import 'package:mobile/component/widget.dart';
import 'package:mobile/screens/splash/splash_controller.dart';

class SplashView extends StatelessWidget {
  SplashView({super.key});

  final SplashController controller = Get.put(SplashController());

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: background,
      body: SafeArea(
        child: Obx(
          () => Column(
            children: [
              /// Main Content
              Expanded(
                child: Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      /// Application Name
                      AnimatedOpacity(
                        opacity: controller.isLogoVisible.value ? 1 : 0,
                        duration: const Duration(milliseconds: 700),
                        child: AnimatedScale(
                          scale: controller.isLogoVisible.value ? 1 : 0.85,
                          duration: const Duration(milliseconds: 700),
                          curve: Curves.easeOutBack,
                          child: customTxt(
                            'Caygnus',
                            34,
                            black,
                            FontWeight.w700,
                          ),
                        ),
                      ),
                      gapH(12),

                      /// Product Engineering Challenge
                      AnimatedOpacity(
                        opacity: controller.isTextVisible.value ? 1 : 0,
                        duration: const Duration(milliseconds: 700),
                        child: AnimatedSlide(
                          offset: controller.isTextVisible.value
                              ? Offset.zero
                              : const Offset(0, 0.2),
                          duration: const Duration(milliseconds: 700),
                          curve: Curves.easeOut,
                          child: customTxt(
                            'Product Engineering Challenge',
                            16,
                            primaryBlue,
                            FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),

              /// Bottom Text
              AnimatedOpacity(
                opacity: controller.isTextVisible.value ? 1 : 0,
                duration: const Duration(milliseconds: 700),
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 24),
                  child: customTxt(
                    'Built with reliability in mind',
                    13,
                    textSecondary,
                    FontWeight.w400,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

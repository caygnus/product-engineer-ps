import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:get/get.dart';

import 'package:mobile/component/colors.dart';
import 'package:mobile/component/texts.dart';
import 'package:mobile/component/widget.dart';
import 'package:mobile/screens/home/home_controller.dart';

class HomeView extends StatelessWidget {
  HomeView({super.key});

  final HomeController controller = Get.put(HomeController());

  @override
  Widget build(BuildContext context) {
    final double buttonWidth = (screenWidth(context) - 62.w) / 2;
    final double fieldWidth = (screenWidth(context) - 62.w) / 2;

    return Scaffold(
      appBar: customAppBar('Trustworthy Memory', primaryBlue, false),
      body: customBody(
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              customTxt('Problem 4 Demo', 25, primaryBlueDark, FontWeight.w700),

              gapH(5.sp),

              customTxt(
                'Provenance • Retrieval • Correction • Deletion',
                12,
                Colors.grey.shade700,
                FontWeight.w500,
              ),

              gapH(16.sp),

              Container(
                width: double.infinity,
                padding: EdgeInsets.all(14.w),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12.r),
                  border: Border.all(color: Colors.grey.shade300),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    customTxt(
                      'Manual Memory',
                      18,
                      primaryBlueDark,
                      FontWeight.w700,
                    ),

                    gapH(5.sp),

                    customTxt(
                      'Store and retrieve your own memory',
                      12,
                      Colors.grey.shade600,
                      FontWeight.w400,
                    ),

                    gapH(12.sp),

                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: customTextField(
                            'Subject',
                            fieldWidth,
                            13,
                            (value) {},
                            controller: controller.subjectController,
                          ),
                        ),
                        gapW(10),
                        Expanded(
                          child: customTextField(
                            'Predicate',
                            fieldWidth,
                            13,
                            (value) {},
                            controller: controller.predicateController,
                          ),
                        ),
                      ],
                    ),

                    gapH(10.sp),

                    customTextField(
                      'Value',
                      double.infinity,
                      13,
                      (value) {},
                      controller: controller.valueController,
                    ),

                    gapH(10.sp),

                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: customButton(
                            48.sp,
                            buttonWidth,
                            primaryBlueDark,
                            primaryBlueDark,
                            8.r,
                            controller.storeManualMemory,
                            customTxt(
                              'Store Memory',
                              13,
                              white,
                              FontWeight.w600,
                            ),
                          ),
                        ),
                        gapW(10),
                        Expanded(
                          child: customButton(
                            48.sp,
                            buttonWidth,
                            Colors.white,
                            primaryBlueDark,
                            8.r,
                            controller.clearManualForm,
                            customTxt(
                              'Clear Form',
                              13,
                              primaryBlueDark,
                              FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),

                    gapH(14.sp),

                    customTextField(
                      'Ask memory, e.g. favorite language',
                      double.infinity,
                      13,
                      (value) {},
                      controller: controller.queryController,
                    ),

                    gapH(10.sp),

                    customButton(
                      48.sp,
                      double.infinity,
                      primaryBlue,
                      primaryBlue,
                      8.r,
                      controller.retrieveManualMemory,
                      customTxt('Retrieve Memory', 13, white, FontWeight.w600),
                    ),
                  ],
                ),
              ),

              gapH(16.sp),

              Obx(
                () => Container(
                  width: double.infinity,
                  height: 220.sp,
                  padding: EdgeInsets.all(14.w),
                  decoration: BoxDecoration(
                    color: Colors.grey.shade100,
                    borderRadius: BorderRadius.circular(12.r),
                    border: Border.all(color: Colors.grey.shade300),
                  ),
                  child: controller.isLoading.value
                      ? const Center(child: CircularProgressIndicator())
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                customTxt(
                                  'Result',
                                  18,
                                  primaryBlueDark,
                                  FontWeight.w700,
                                ),
                                const Spacer(),
                                InkWell(
                                  onTap: controller.clearResult,
                                  child: customTxt(
                                    'Clear',
                                    13,
                                    primaryBlue,
                                    FontWeight.w600,
                                  ),
                                ),
                              ],
                            ),

                            gapH(8.sp),

                            customTxt(
                              controller.apiMessage.value,
                              14,
                              Colors.black87,
                              FontWeight.w600,
                            ),

                            if (controller.result.value.isNotEmpty) ...[
                              gapH(10.sp),

                              Expanded(
                                child: SingleChildScrollView(
                                  child: SelectableText(
                                    controller.result.value,
                                    style: TextStyle(
                                      fontSize: 11.sp,
                                      height: 1.4,
                                      color: Colors.black87,
                                      fontFamily: 'monospace',
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                ),
              ),

              gapH(20.sp),

              customTxt(
                'Deterministic Demo',
                18,
                primaryBlueDark,
                FontWeight.w700,
              ),

              gapH(12.sp),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.testBackendConnection,
                    customTxt('1. Test\nBackend', 13, white, FontWeight.w600),
                  ),

                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.storePuneMemory,
                    customTxt('2. Store\nPune', 13, white, FontWeight.w600),
                  ),
                ],
              ),

              gapH(10.sp),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.retrieveLocation,
                    customTxt(
                      '3. Retrieve\nLocation',
                      13,
                      white,
                      FontWeight.w600,
                    ),
                  ),

                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.correctToMumbai,
                    customTxt(
                      '4. Correct to\nMumbai',
                      13,
                      white,
                      FontWeight.w600,
                    ),
                  ),
                ],
              ),

              gapH(10.sp),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.inspectCurrentMemory,
                    customTxt('5. Inspect\nMemory', 13, white, FontWeight.w600),
                  ),

                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.showMemoryHistory,
                    customTxt(
                      '6. Supersession\nHistory',
                      13,
                      white,
                      FontWeight.w600,
                    ),
                  ),
                ],
              ),

              gapH(10.sp),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.retrieveLocation,
                    customTxt(
                      '7. Retrieve After\nCorrection',
                      13,
                      white,
                      FontWeight.w600,
                    ),
                  ),

                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.deleteCurrentMemory,
                    customTxt('8. Delete\nMemory', 13, white, FontWeight.w600),
                  ),
                ],
              ),

              gapH(10.sp),

              Row(
                children: [
                  customButton(
                    58.sp,
                    buttonWidth,
                    primaryBlueDark,
                    primaryBlueDark,
                    8.r,
                    controller.retrieveLocation,
                    customTxt(
                      '9. Retrieve After\nDeletion',
                      13,
                      white,
                      FontWeight.w600,
                    ),
                  ),
                ],
              ),

              gapH(25.sp),
            ],
          ),
        ),
      ),
    );
  }
}

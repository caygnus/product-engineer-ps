import 'package:flutter/material.dart';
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
    return Scaffold(
      appBar: customAppBar('Home', primaryBlue, false),
      body: customBody(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.center,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Align(
              alignment: Alignment.center,
              child: customTxt("Home", 24, black, FontWeight.w600),
            ),
          ],
        ),
      ),
    );
  }
}

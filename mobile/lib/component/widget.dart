import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:mobile/component/texts.dart';
import 'colors.dart';

SizedBox gapH(double value) => SizedBox(height: value);
SizedBox gapW(double value) => SizedBox(width: value);

double screenHeight(BuildContext context) => MediaQuery.of(context).size.height;
double screenWidth(BuildContext context) => MediaQuery.of(context).size.width;

MaterialButton customButton(
  double ht,
  double wt,
  Color btnclr,
  Color bdrclr,
  double rdus,
  VoidCallback clk,
  Widget widget,
) {
  return MaterialButton(
    highlightColor: primaryBlueLight,
    elevation: 0.0,
    height: ht,
    minWidth: wt,
    color: btnclr,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(rdus),
      side: BorderSide(color: bdrclr),
    ),
    onPressed: clk,
    child: widget,
  );
}

class CustomBody extends StatelessWidget {
  final Widget child;
  final Widget? floatingWidget;
  final Alignment alignment;

  const CustomBody({
    super.key,
    required this.child,
    this.floatingWidget,
    this.alignment = Alignment.center,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: screenWidth(context),
      height: screenHeight(context),
      color: background,
      child: SafeArea(
        child: Stack(
          children: [
            Align(
              alignment: alignment,
              child: Padding(
                padding: const EdgeInsets.only(
                  left: 20,
                  top: 30,
                  right: 20,
                  bottom: 10,
                ),
                child: child,
              ),
            ),

            if (floatingWidget != null)
              Positioned(
                left: 20,
                right: 20,
                bottom: 20,
                child: floatingWidget!,
              ),
          ],
        ),
      ),
    );
  }
}

AppBar customAppBar(String title, Color color, bool isArrow, {Widget? action}) {
  return AppBar(
    backgroundColor: primaryBlueLight,
    elevation: 0,
    scrolledUnderElevation: 0,
    leading: isArrow
        ? IconButton(
            onPressed: () {
              Get.back();
            },
            icon: const Icon(Icons.arrow_back, color: black),
          )
        : null,

    title: customTxt(title, 18, color, FontWeight.w600),
    centerTitle: true,
    automaticallyImplyLeading: false,
    actions: action != null ? [action, gapW(8)] : null,
  );
}

Widget customBody({
  Color? bgColor,
  PreferredSizeWidget? appBar,
  required Widget child,
}) {
  return Scaffold(
    backgroundColor: bgColor ?? background,
    appBar: appBar,
    body: Padding(
      padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
      child: child,
    ),
  );
}

Widget customTextField(
  String txt,
  double wt,
  double txtsz,
  Function(String) onChanged, {
  TextEditingController? controller,
  String? Function(String?)? validator,
  TextInputType keyboardType = TextInputType.text,
  String? prefixText,
}) {
  return SizedBox(
    height: 50,
    width: wt,
    child: TextFormField(
      controller: controller,
      cursorHeight: 18,
      cursorColor: primaryBlue,
      onChanged: onChanged,
      validator: validator,
      keyboardType: keyboardType,
      textInputAction: TextInputAction.next,

      // Typed text
      style: const TextStyle(
        color: black,
        fontSize: 14,
        fontWeight: FontWeight.w500,
        fontFamily: "Outfit",
      ),

      decoration: InputDecoration(
        filled: true,
        fillColor: surface,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12),
        hintText: txt,

        // Hint text like Subject, Predicate, Value
        hintStyle: TextStyle(
          color: textSecondary,
          fontSize: txtsz,
          fontWeight: FontWeight.w500,
          fontFamily: "Outfit",
        ),

        prefixIcon: prefixText != null
            ? Padding(
                padding: const EdgeInsets.only(left: 12, top: 2.5),
                child: customTxt(
                  prefixText,
                  16,
                  textSecondary,
                  FontWeight.w600,
                ),
              )
            : null,

        prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),

        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(width: 1, color: border),
        ),

        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(width: 1, color: border),
        ),

        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(width: 1.5, color: primaryBlue),
        ),

        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(width: 1, color: error),
        ),

        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(width: 1.5, color: error),
        ),
      ),
    ),
  );
}

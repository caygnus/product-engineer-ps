import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

Text customTxt(String text, double size, Color clr, FontWeight weight) {
  return Text(
    text,
    style: TextStyle(
      color: clr,
      fontSize: size.sp,
      fontWeight: weight,
      fontFamily: "Manrope",
    ),
  );
}

Text customOvfTxt(String text, double size, Color clr, FontWeight weight) {
  return Text(
    text,
    style: TextStyle(
      color: clr,
      fontSize: size.sp,
      fontWeight: weight,
      fontFamily: "Manrope",
    ),
    maxLines: 1,
    overflow: TextOverflow.ellipsis,
  );
}

Text customSpTxt(String text, double size, Color clr, FontWeight weight) {
  return Text(
    text,
    style: TextStyle(
      color: clr,
      fontSize: size.sp,
      fontWeight: weight,
      fontFamily: "Manrope",
      letterSpacing: 1.4,
    ),
  );
}

Text customParaTxt(
  String txt,
  double size,
  Color clr,
  FontWeight weight,
  TextAlign align,
) {
  return Text(
    txt,
    textAlign: align,
    style: TextStyle(
      color: clr,
      fontSize: size.sp,
      fontWeight: weight,
      fontFamily: "Manrope",
    ),
  );
}
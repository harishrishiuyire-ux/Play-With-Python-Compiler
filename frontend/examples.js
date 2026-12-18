// Add your own examples here. Each one needs a title and code.
window.EXAMPLES = [
  { group: "First steps", items: [
    { title: "Hello, world", code: `print("Hello, world!")
print("Welcome to Python")
` },
    { title: "Variables and types", code: `name = "Asha"
age = 20
height = 1.65
is_student = True

print(name, type(name))
print(age, type(age))
print(height, type(height))
print(is_student, type(is_student))
` },
    { title: "Ask for input", code: `name = input("What is your name? ")
year = int(input("Which year were you born? "))

print(f"Hi {name}!")
print(f"You turn {2030 - year} in 2030.")
` },
    { title: "Add two numbers", code: `a = float(input("First number: "))
b = float(input("Second number: "))

print("Sum:", a + b)
` },
  ]},
  { group: "Decisions", items: [
    { title: "Even or odd", code: `number = int(input("Enter a whole number: "))

if number % 2 == 0:
    print(number, "is even")
else:
    print(number, "is odd")
` },
    { title: "Grade from marks", code: `marks = int(input("Marks out of 100: "))

if marks >= 90:
    grade = "A"
elif marks >= 75:
    grade = "B"
elif marks >= 50:
    grade = "C"
else:
    grade = "Needs practice"

print("Grade:", grade)
` },
    { title: "Simple calculator", code: `a = float(input("First number: "))
operator = input("Choose + - * or /: ")
b = float(input("Second number: "))

if operator == "+":
    print(a + b)
elif operator == "-":
    print(a - b)
elif operator == "*":
    print(a * b)
elif operator == "/":
    if b == 0:
        print("You can't divide by zero")
    else:
        print(a / b)
else:
    print("Unknown operator")
` },
  ]},
  { group: "Loops", items: [
    { title: "Multiplication table", code: `number = int(input("Table of: "))

for i in range(1, 11):
    print(f"{number} x {i} = {number * i}")
` },
    { title: "Star triangle", code: `rows = 6

for row in range(1, rows + 1):
    spaces = " " * (rows - row)
    stars = "*" * (2 * row - 1)
    print(spaces + stars)
` },
    { title: "Guess the number", code: `import random

secret = random.randint(1, 20)
guess = 0

while guess != secret:
    guess = int(input("Guess a number from 1 to 20: "))
    if guess < secret:
        print("Too low")
    elif guess > secret:
        print("Too high")

print("You got it!")
` },
  ]},
  { group: "Functions", items: [
    { title: "Factorial", code: `def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

for n in range(1, 8):
    print(f"{n}! = {factorial(n)}")
` },
    { title: "Prime numbers", code: `def is_prime(n):
    if n < 2:
        return False
    for divisor in range(2, int(n ** 0.5) + 1):
        if n % divisor == 0:
            return False
    return True

primes = [n for n in range(1, 51) if is_prime(n)]
print("Primes up to 50:", primes)
` },
    { title: "Fibonacci series", code: `def fibonacci(count):
    a, b = 0, 1
    for _ in range(count):
        yield a
        a, b = b, a + b

print(list(fibonacci(12)))
` },
  ]},
  { group: "Lists and text", items: [
    { title: "List basics", code: `fruits = ["mango", "banana", "apple"]

fruits.append("guava")
fruits.sort()

for position, fruit in enumerate(fruits, start=1):
    print(position, fruit)

print("Total:", len(fruits))
` },
    { title: "Dictionary of marks", code: `marks = {"Maths": 88, "Science": 92, "English": 79}

for subject, score in marks.items():
    print(f"{subject:10} {score}")

average = sum(marks.values()) / len(marks)
print(f"Average: {average:.1f}")
` },
    { title: "Palindrome check", code: `text = input("Enter a word: ")
cleaned = text.lower().replace(" ", "")

if cleaned == cleaned[::-1]:
    print(text, "is a palindrome")
else:
    print(text, "is not a palindrome")
` },
    { title: "Handle an error", code: `try:
    number = int(input("Enter a number: "))
    print("100 divided by it is", 100 / number)
except ValueError:
    print("That wasn't a whole number")
except ZeroDivisionError:
    print("You can't divide by zero")
` },
  ]},
];
